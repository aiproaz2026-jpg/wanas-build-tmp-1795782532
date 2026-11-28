import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, PermissionsAndroid, Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { WebView } from "react-native-webview";
import { requestRecordingPermissionsAsync } from "expo-audio";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { reportCrash } from "@/lib/crash-report";
import { buildVideoCallHtml } from "@/lib/video-call-html";
import { themedStyles } from "@/lib/theme-runtime";
import { startCallAudio, stopCallAudio, setSpeaker } from "@/lib/call-audio";

/**
 * مكالمة فيديو 1:1 في الونسة: مكوّن مستقل بغرفته (kind "vcall") وحالته وإعدادات صوته.
 * مش مشترك مع المجالس ولا مع الأنواع التانية من المكالمات.
 */
export function VideoCallRoom({ id, displayName, onClose }: { id: string; displayName?: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [speakerOn, setSpeakerOn] = useState(true);
  const tried = useRef<string[]>([]);
  const retries = useRef(0);

  // إعدادات الصوت الخاصة بالنوع ده: سماعة خارجية من الأول
  useEffect(() => {
    startCallAudio(true, true);
    return () => stopCallAudio();
  }, []);

  useEffect(() => {
    let dead = false;
    setError(null);
    setHtml(null);
    setLoaded(false);
    void (async () => {
      try {
        if (Platform.OS !== "web") {
          const p = await requestRecordingPermissionsAsync().catch(() => null);
          if (p && !p.granted) {
            if (!dead) setError("لازم تسمح بالميكروفون من إعدادات الهاتف عشان تتكلم في المكالمة.");
            return;
          }
        if (Platform.OS === "android") {
          const c = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA).catch(() => null);
          if (c !== PermissionsAndroid.RESULTS.GRANTED) {
            if (!dead) setError("لازم تسمح بالكاميرا من إعدادات الهاتف عشان مكالمة الفيديو تشتغل.");
            return;
          }
        }
        }
        const { data, error: err } = await supabase.functions.invoke("voice-token", { body: { kind: "vcall", id, exclude: tried.current } });
        if (err || !data?.token) throw new Error((data as { error?: string } | null)?.error ?? err?.message ?? "no token");
        tried.current = [...tried.current, String(data.provider)];
        if (!dead) setHtml(buildVideoCallHtml({ url: data.url, token: data.token, name: data.name ?? displayName ?? "ونس", peer: displayName ?? "" }));
      } catch (e) {
        tried.current = [];
        retries.current = 0;
        void reportCrash({ phase: "launch", message: e instanceof Error ? e.message : "voice-token failed" });
        if (!dead) setError("مقدرناش نجهّز المكالمة دلوقتي — جرّب تاني بعد شوية.");
      }
    })();
    return () => {
      dead = true;
    };
  }, [id, displayName, attempt]);

  function onMessage(e: { nativeEvent: { data: string } }) {
    try {
      const m = JSON.parse(e.nativeEvent.data) as { t: string; message?: string };
      if (m.t === "leave") onClose();
      else if (m.t === "state") setLoaded(true);
      else if (m.t === "error") {
        setLoaded(true);
        void reportCrash({ phase: "launch", message: String(m.message ?? "call error") });
        if (retries.current < 3) {
          retries.current += 1;
          setLoaded(false);
          setAttempt((n) => n + 1);
          return;
        }
        setError(m.message ?? "مقدرناش ندخل المكالمة");
      }
    } catch {
      /* رسالة مش بتاعتنا */
    }
  }

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 8, paddingBottom: insets.bottom }]}>
      <View style={styles.head}>
        <Pressable
          onPress={() => { const next = !speakerOn; setSpeakerOn(next); setSpeaker(next); }}
          hitSlop={10}
          style={styles.spk}
          accessibilityRole="button"
          accessibilityLabel={speakerOn ? "سماعة خارجية شغّالة، اضغط لسماعة الودن" : "سماعة الودن شغّالة، اضغط للسماعة الخارجية"}
        >
          <Ionicons name={speakerOn ? "volume-high" : "ear-outline"} size={22} color="#fff" />
        </Pressable>
        <Text style={styles.title}>مكالمة فيديو · داخل ونس</Text>
      </View>
      {!loaded && !error && (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.goldText} />
          <Text style={styles.loadingText}>بنجهّز المكالمة…</Text>
        </View>
      )}
      {!!error && (
        <View style={{ alignItems: "center", gap: 10, padding: 12 }}>
          <Text style={styles.error}>{error}</Text>
          <Pressable onPress={() => setAttempt((n) => n + 1)} style={styles.retry}>
            <Text style={{ color: colors.goldText, fontSize: 13 }}>جرّب تاني</Text>
          </Pressable>
        </View>
      )}
      {html && !error && (
        <WebView
          source={{ html, baseUrl: "https://wanas.app/" }}
          style={{ flex: 1, backgroundColor: "#0d0d0f" }}
          onMessage={onMessage}
          onError={() => setError("مقدرناش نفتح المكالمة — اتأكد من النت وجرّب تاني.")}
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
    head: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12, minHeight: 44, paddingHorizontal: 64 },
    title: { color: "#fff", fontSize: 13 },
    spk: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.12)" },
    retry: { padding: 8 },
    loading: { position: "absolute", top: "45%", alignSelf: "center", alignItems: "center", gap: 8, zIndex: 2 },
    loadingText: { color: "#fff", fontSize: 12 },
    error: { color: colors.red, fontSize: 12, textAlign: "center", padding: 12 },
  }),
);
