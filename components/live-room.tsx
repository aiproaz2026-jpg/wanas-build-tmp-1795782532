import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View, PermissionsAndroid } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { WebView } from "react-native-webview";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { requestRecordingPermissionsAsync } from "expo-audio";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { reportCrash } from "@/lib/crash-report";
import { buildLiveRoomHtml } from "@/lib/live-room-html";
import { themedStyles } from "@/lib/theme-runtime";

import { friendlyError } from "@/lib/error-text";
/** البث المباشر: مكوّن مستقل (مش مرتبط بغرفة المكالمات ولا المجالس). المضيف بيذيع، والباقي بيشاهد. */
export function LiveRoom({ id, host, title, onClose, onEnded, onReact, onBar, flags, guest, onGuestEnd }: { id: string; host: boolean; title: string; onClose: () => void; onEnded?: () => void; onReact?: (k: string) => void; onBar?: (h: number) => void; flags?: { reactions: boolean; comments: boolean; guestMuted?: boolean }; guest?: boolean; onGuestEnd?: () => void }) {
  const insets = useSafeAreaInsets();
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const tried = useRef<string[]>([]);
  const retries = useRef(0);
  const wv = useRef<WebView>(null);
  const push = React.useCallback(() => { wv.current?.injectJavaScript(`window.setFlags&&window.setFlags(${JSON.stringify({ reactions: flags?.reactions !== false, comments: flags?.comments !== false, guestMuted: !!flags?.guestMuted })});true;`); }, [flags?.reactions, flags?.comments, flags?.guestMuted]);
  useEffect(() => { push(); }, [push]);

  useEffect(() => {
    let dead = false;
    void (async () => {
      try {
        setError(null); setHtml(null); setLoaded(false);
        if ((host || guest) && Platform.OS !== "web") {
          const p = await requestRecordingPermissionsAsync().catch(() => null);
          if (p && !p.granted) { if (!dead) setError("لازم تسمح بالكاميرا والميكروفون من إعدادات الهاتف عشان تذيع."); return; }
          if (Platform.OS === "android") {
            const c = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA).catch(() => null);
            if (c !== PermissionsAndroid.RESULTS.GRANTED) { if (!dead) setError("لازم تسمح بالكاميرا والميكروفون من إعدادات الهاتف عشان تذيع."); return; }
          }
        }
        const { data, error: err } = await supabase.functions.invoke("voice-token", { body: { kind: "live", id, exclude: tried.current } });
        if (err || !data?.token) throw new Error((data as { error?: string } | null)?.error ?? err?.message ?? "no token");
        tried.current = [...tried.current, String(data.provider)];
        if (!dead) setHtml(buildLiveRoomHtml({ url: data.url, token: data.token, name: data.name ?? "ونس", title, host: !!host && data.role === "host", guest: !host && data.role === "guest" }));
      } catch (e) {
        tried.current = []; retries.current = 0;
        void reportCrash({ phase: "launch", message: "live-token " + (friendlyError(e, "failed")) });
        if (!dead) setError("مقدرناش نجهّز الغرفة دلوقتي — جرّب تاني بعد شوية.");
      }
    })();
    return () => { dead = true; };
  }, [id, host, title, attempt, guest]);

  function onMessage(e: { nativeEvent: { data: string } }) {
    try {
      const m = JSON.parse(e.nativeEvent.data) as { t: string; message?: string; h?: number };
      if (m.t === "state") { setLoaded(true); push(); }
      else if (m.t === "ended") onEnded?.();
      else if (m.t === "react") onReact?.(String((m as { k?: string }).k ?? "heart"));
      else if (m.t === "bar") onBar?.(Number(m.h) || 0);
      else if (m.t === "guestend") onGuestEnd?.();
      else if (m.t === "leave") onClose();
      else if (m.t === "warn") void reportCrash({ phase: "launch", message: "live-warn " + String(m.message ?? "") });
      else if (m.t === "error") {
        setLoaded(true);
        void reportCrash({ phase: "launch", message: "live-error " + String(m.message ?? "") });
        if (retries.current < 3) { retries.current += 1; setLoaded(false); setAttempt((n) => n + 1); return; }
        setError(m.message ?? "مقدرناش ندخل الغرفة");
      }
    } catch { /* مش بتاعتنا */ }
  }

  return (
    <View style={[styles.wrap, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom - 8, 0) }]}>
      {!loaded && !error && (
        <View style={styles.loading}><ActivityIndicator color={colors.goldText} /><Text style={styles.loadingText}>بنجهّز الغرفة…</Text></View>
      )}
      {!!error && (
        <View style={styles.err}>
          <Text style={styles.errText}>{error}</Text>
          <Pressable onPress={() => setAttempt((n) => n + 1)} style={styles.btn}><Text style={{ color: colors.goldText, fontSize: 13 }}>جرّب تاني</Text></Pressable>
          <Pressable onPress={onClose} style={styles.btn}><Text style={{ color: "#fff", fontSize: 13 }}>رجوع</Text></Pressable>
        </View>
      )}
      {html && !error && (
        <WebView
          ref={wv}
          source={{ html, baseUrl: "https://wanas.app/" }}
          style={{ flex: 1, backgroundColor: "#000" }}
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
          textZoom={100}
          setBuiltInZoomControls={false}
          overScrollMode="never"
        />
      )}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    wrap: { flex: 1, backgroundColor: "#000" },
    loading: { position: "absolute", top: "45%", alignSelf: "center", alignItems: "center", gap: 8, zIndex: 2 },
    loadingText: { color: "#fff", fontSize: 12 },
    err: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 20 },
    errText: { color: colors.red, fontSize: 13, textAlign: "center" },
    btn: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.1)" },
  }),
);
