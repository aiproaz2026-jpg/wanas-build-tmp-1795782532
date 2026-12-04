import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { WebView } from "react-native-webview";
import { PermissionsAndroid } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { requestRecordingPermissionsAsync } from "expo-audio";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { fetchRtcFallback } from "@/lib/rtc-fallback";
import { reportCrash } from "@/lib/crash-report";
import { getCallSettings, loadCallSettings } from "@/lib/call-settings";
import { buildVoiceCallHtml } from "@/lib/voice-call-html";
import { buildVideoCallHtml } from "@/lib/video-call-html";
import { setSpeaker, startCallAudio, stopCallAudio } from "@/lib/call-audio";
import { themedStyles } from "@/lib/theme-runtime";

import { friendlyError } from "@/lib/error-text";
/**
 * غرفة مكالمة ١:١ حقيقية داخل التطبيق (LiveKit عبر WebView).
 * صفحة المكالمة مستقلة تمامًا عن المجالس والبث: صوت واحد بس (عنصر التشغيل نفسه)،
 * من غير تكبير ولا تشغيل مزدوج، وسماعة الأذن افتراضي في المكالمة الصوتية.
 */
export function CallRoom({
  kind,
  id,
  displayName,
  video = false,
  onClose,
}: {
  kind: "call" | "vcall";
  id: string;
  displayName?: string;
  video?: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [warn, setWarn] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [fbUrl, setFbUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [speakerOn, setSpeakerOn] = useState(video);
  const tried = useRef<string[]>([]);
  const autoRetries = useRef(0);

  // توجيه صوت المكالمة على أندرويد: سماعة الأذن للمكالمة الصوتية، والسماعة الخارجية للفيديو
  useEffect(() => {
    startCallAudio(video, video);
    return () => stopCallAudio();
  }, [video]);

  // صلاحية الميكروفون من النظام الأول، وبعدها توكن الغرفة من السيرفر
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
        }
        if (Platform.OS === "android" && video) {
          // الكاميرا مش بتمنع الدخول: لو اترفضت المكالمة بتفتح بالصوت ورسالة واضحة
          const c = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA).catch(() => null);
          if (c !== PermissionsAndroid.RESULTS.GRANTED && !dead) setWarn("لازم تسمح بالكاميرا من إعدادات الهاتف عشان مكالمة الفيديو تشتغل.");
        }
        const { data, error: err } = await supabase.functions.invoke("voice-token", { body: { kind, id, exclude: tried.current } });
        if (err || !data?.token) throw new Error((data as { error?: string } | null)?.error ?? err?.message ?? "no token");
        tried.current = [...tried.current, String(data.provider)];
        const peerName = displayName ?? "";
        await loadCallSettings();
        const page = video
          ? buildVideoCallHtml({ url: data.url, token: data.token, name: data.name ?? peerName ?? "ونس", peer: peerName, ns: getCallSettings().noiseSuppression, hq: getCallSettings().hqAudio })
          : buildVoiceCallHtml({ url: data.url, token: data.token, name: data.name ?? peerName ?? "ونس", peer: peerName, ns: getCallSettings().noiseSuppression, hq: getCallSettings().hqAudio });
        if (!dead) setHtml(page);
      } catch (e) {
        tried.current = [];
        autoRetries.current = 0;
        void reportCrash({ phase: "launch", message: friendlyError(e, "voice-token failed") });
        const fb = await fetchRtcFallback(kind, id).catch(() => null);
        if (fb && !dead) { setFbUrl(fb.url); void reportCrash({ phase: "launch", message: `rtc fallback ${fb.provider}` }); return; }
        if (!dead) setError("مقدرناش نجهّز الغرفة دلوقتي — جرّب تاني بعد شوية.");
      }
    })();
    return () => {
      dead = true;
    };
  }, [kind, id, video, displayName, attempt]);

  function onMessage(e: { nativeEvent: { data: string } }) {
    try {
      const m = JSON.parse(e.nativeEvent.data) as { t: string; message?: string };
      if (m.t === "leave") {
        onClose();
      } else if (m.t === "state") {
        setLoaded(true);
      } else if (m.t === "warn") {
        void reportCrash({ phase: "launch", message: "call-warn " + String(m.message ?? "") });
        if (/camera|mic/i.test(String(m.message))) setWarn(String(m.message).slice(0, 120));
      } else if (m.t === "error") {
        setLoaded(true);
        void reportCrash({ phase: "launch", message: String(m.message ?? "room error") });
        if (autoRetries.current < 3) {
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

  const toggleSpeaker = () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    setSpeaker(next);
  };

  return (
    <View style={[styles.wrap, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom - 8, 0) }]}>
      <View style={styles.head}>
        <Text style={styles.title}>{video ? "مكالمة فيديو" : "غرفة الصوت"} · داخل ونس</Text>
        <View style={styles.headBtns}>
          {!video && (
            <Pressable onPress={toggleSpeaker} hitSlop={10} style={styles.close} accessibilityLabel="السماعة">
              <Ionicons name={speakerOn ? "volume-high" : "volume-low"} size={22} color="#fff" />
            </Pressable>
          )}
          <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityLabel="اقفل">
            <Ionicons name="close" size={22} color="#fff" />
          </Pressable>
        </View>
      </View>
      {!!warn && <Text style={styles.error}>{warn}</Text>}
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
          onLoadEnd={() => { if (fbUrl) setLoaded(true); }}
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
    headBtns: { flexDirection: "row", alignItems: "center", gap: 6 },
    title: { color: "#fff", fontSize: 13 },
    close: { padding: 4 },
    loading: { position: "absolute", top: "45%", alignSelf: "center", alignItems: "center", gap: 8, zIndex: 2 },
    loadingText: { color: "#fff", fontSize: 12 },
    error: { color: colors.red, fontSize: 12, textAlign: "center", padding: 12 },
  }),
);
