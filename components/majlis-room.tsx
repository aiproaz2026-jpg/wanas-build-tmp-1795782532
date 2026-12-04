import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, PermissionsAndroid, Platform, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { WebView } from "react-native-webview";
import { requestRecordingPermissionsAsync } from "expo-audio";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { fetchRtcFallback } from "@/lib/rtc-fallback";
import { reportCrash } from "@/lib/crash-report";
import { buildVoiceRoomHtml } from "@/lib/voice-room-html";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { setPresence, clearPresence } from "@/lib/room-presence";
import { themedStyles } from "@/lib/theme-runtime";

import { friendlyError } from "@/lib/error-text";
/**
 * غرفة صوت حقيقية داخل التطبيق — مزوّد مجاني بدون تسجيل دخول (LiveKit) عبر WebView بشكل ونس مع صلاحية الميكروفون.
 * مفيش خروج للتطبيق ولا تحميل تطبيق خارجي. على الويب بنستخدم iframe مباشرة.
 * ملاحظة: الصوت بيحتاج إنترنت، وأول مرة هيطلب صلاحية الميكروفون من النظام.
 */
export function MajlisRoom({
  kind,
  id,
  displayName,
  video = false,
  recorded = false,
  onClose,
}: {
  kind: "council" | "squad";
  id: string;
  displayName?: string;
  video?: boolean;
  recorded?: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [html, setHtml] = useState<string | null>(null);
  const [fbUrl, setFbUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const tried = useRef<string[]>([]);
  const autoRetries = useRef(0);

  // صلاحية الميكروفون من النظام الأول، وبعدها توكن الغرفة من السيرفر (مزوّد مجاني بدون تسجيل دخول للمستخدم)
  useEffect(() => {
    let dead = false;
    setError(null);
    setHtml(null);
    setFbUrl(null);
    setLoaded(false);
    void (async () => {
      try {
        if (Platform.OS !== "web") {
          const p = await requestRecordingPermissionsAsync().catch(() => null);
          if (p && !p.granted) {
            if (!dead) setError("لازم تسمح بالميكروفون من إعدادات الهاتف عشان تتكلم في الغرفة.");
            return;
          }
          if (video && Platform.OS === "android") {
            const c = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA).catch(() => null);
            if (c !== PermissionsAndroid.RESULTS.GRANTED) {
              if (!dead) setError("لازم تسمح بالكاميرا من إعدادات الهاتف عشان مكالمة الفيديو تشتغل.");
              return;
            }
          }
        }
        const { data, error: err } = await supabase.functions.invoke("voice-token", { body: { kind, id, exclude: tried.current } });
        if (err || !data?.token) throw new Error((data as { error?: string } | null)?.error ?? err?.message ?? "no token");
        tried.current = [...tried.current, String(data.provider)];
        const page = buildVoiceRoomHtml({ url: data.url, token: data.token, name: data.name ?? displayName ?? "ونس", title: displayName ?? "", video, recorded, role: data.role ?? "speaker", sounds: false, pair: false });
        if (!dead) setHtml(page);
      } catch (e) {
        tried.current = []; autoRetries.current = 0; // الرجوع للمزوّد الأساسي عند «جرّب تاني»
        void reportCrash({ phase: "launch", message: friendlyError(e, "voice-token failed") });
        const fb = await fetchRtcFallback(kind, id).catch(() => null);
        if (fb && !dead) { setFbUrl(fb.url); void reportCrash({ phase: "launch", message: `rtc fallback ${fb.provider}` }); return; }
        if (!dead) setError("مقدرناش نجهّز الغرفة دلوقتي — جرّب تاني بعد شوية.");
      }
    })();
    return () => {
      dead = true;
    };
  }, [kind, id, video, recorded, displayName, attempt]);
  useEffect(() => () => clearPresence(), []);

  function onMessage(e: { nativeEvent: { data: string } }) {
    try {
      const m = JSON.parse(e.nativeEvent.data) as { t: string; message?: string };
      if (m.t === "presence") { const pr = m as unknown as { speaking: string[]; muted: string[] }; if (kind === "council") setPresence({ speaking: pr.speaking ?? [], muted: pr.muted ?? [] }); }
      else if (m.t === "leave") { clearPresence(); onClose(); }
      else if (m.t === "state") setLoaded(true);
      else if (m.t === "admin") {
        const a = m as unknown as { action: string; target: string };
        void supabase.functions.invoke("voice-token", { body: { kind, id, action: a.action, target: a.target } }).then(({ data }) => {
          const err = (data as { error?: string } | null)?.error;
          if (err) Alert.alert("مش اتنفّذ", err);
        });
      }
      else if (m.t === "error") {
        setLoaded(true);
        void reportCrash({ phase: "launch", message: String(m.message ?? "room error") });
        // فشل مع المزوّد الحالي: نجرّب المزوّد التالي لو فيه، وإلا نعرض الخطأ
        if (autoRetries.current < 3) {
          // السيرفر ده فشل أو وصل للحد: نبدّل لسيرفر الصوت التالي تلقائيًا (الأساسي مستبعد)
          autoRetries.current += 1;
          setLoaded(false);
          setAttempt((n) => n + 1);
          return;
        }
        setError(m.message ?? "مقدرناش ندخل الغرفة");
      }
    } catch {
      /* رسالة مش بتاعتنا */
    }
  }

  return (
    <View style={[styles.wrap, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom - 8, 0) }]}>
      <View style={styles.head}>
        <Text style={styles.title}>{video ? "مكالمة فيديو" : "غرفة الصوت"} · داخل ونس</Text>
        <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10 }}>
          <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
            <Ionicons name="close" size={22} color="#fff" />
          </Pressable>
        </View>
      </View>
      {!loaded && !error && (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.goldText} />
          <Text style={styles.loadingText}>بنجهّز الغرفة…</Text>
        </View>
      )}
      {!!error && (
        <View style={{ alignItems: "center", gap: 10, padding: 12 }}>
          <Text style={styles.error}>{error}</Text>
          <Pressable onPress={() => setAttempt((n) => n + 1)} style={styles.close}>
            <Text style={{ color: colors.goldText, fontSize: 13 }}>جرّب تاني</Text>
          </Pressable>
        </View>
      )}
      {(html || fbUrl) && !error && (
        <WebView
          source={fbUrl ? { uri: fbUrl } : { html: html as string, baseUrl: "https://wanas.app/" }}
          onLoadEnd={() => { if (fbUrl) setLoaded(true); }} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} overScrollMode="never"
          style={{ flex: 1, backgroundColor: "#0d0d0f" }}
          onMessage={onMessage}
          onError={() => setError("مقدرناش نفتح الغرفة — اتأكد من النت وجرّب تاني.")}
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          mediaCapturePermissionGrantType="grant"
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={(req) => /^(https?:|about:|blob:|data:)/i.test(req.url)}
          javaScriptEnabled
          domStorageEnabled
          originWhitelist={["*"]}
          androidLayerType="hardware"
        />
      )}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    wrap: { flex: 1, backgroundColor: "#000" },
    head: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 10, backgroundColor: "#000" },
    title: { color: "#fff", fontSize: 13 },
    close: { padding: 4 },
    loading: { position: "absolute", top: "45%", alignSelf: "center", alignItems: "center", gap: 8, zIndex: 2 },
    loadingText: { color: "#fff", fontSize: 12 },
    error: { color: colors.red, fontSize: 12, textAlign: "center", padding: 12 },
  }),
);
