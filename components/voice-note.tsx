import { useMediaVersion } from "@/lib/media";
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { invokeChain } from "@/lib/fn-chain";
import { supabase } from "@/lib/supabase";
import { downloadCommentMedia } from "@/components/comment-media";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { colors } from "@/constants/wanas";
import { signedMediaUrl, publicMediaUrl } from "@/lib/media";
import { probeVideoDuration } from "@/lib/video-duration";

import { themedStyles } from "@/lib/theme-runtime";
/** مشغّل رسالة صوتية قصيرة (بطاقة شكر · ونسة الصباح · مرفقات). */
// مشغّل واحد بس في نفس الوقت: أي رسالة صوتية جديدة بتوقّف اللي قبلها
let stopActive: (() => void) | null = null;

/** مدة بصيغة واتساب: 0:12 */
function fmt(seconds: number): string {
  const total = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function VoiceNote({ path, label = "رسالة صوتية", onPlayed, onGold }: { path: string; label?: string; onPlayed?: () => void; onGold?: boolean }) {
  const mediaV = useMediaVersion();
  const [url, setUrl] = useState<string | null>(null);
  const [player, setPlayer] = useState<AudioPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);
  // التفريغ بأمر المستخدم: بيتحفظ على الجهاز، ومش بيتعمل تلقائي
  const [tr, setTr] = useState<string | null>(null);
  const [trBusy, setTrBusy] = useState(false);
  // التفريغ مخفي افتراضيًا — يظهر بس لما المستخدم يضغط «عرض التفريغ»
  const [trHidden, setTrHidden] = useState(true);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      // ملف محلي (تسجيل لسه ما اترفعش) — بنشغّله زي ما هو
      if (/^(file|content|ph|assets-library):/.test(path)) { if (active) setUrl(path); return; }
      // التوقيع الجماعي أولًا (chat-media خاص)، وبعده توقيع فردي كخط تاني
      const cached = publicMediaUrl(path);
      if (cached) { if (active) setUrl(cached); return; }
      const signed = await signedMediaUrl(path).catch(() => null);
      if (active) setUrl(signed ?? publicMediaUrl(path));
    })();
    return () => {
      active = false;
    };
  }, [path, mediaV]);

  useEffect(() => {
    return () => {
      try {
        player?.release();
      } catch {
        // المشغّل ممكن يكون اتقفل قبل كده
      }
    };
  }, [player]);

  // بنجهّز المشغّل بمجرد ما الرابط يجهز عشان مدة الفويس تبان في الفقاعة قبل التشغيل.
  useEffect(() => {
    if (!url) return;
    let p: AudioPlayer | null = null;
    try {
      p = createAudioPlayer({ uri: url });
      const read = (st: { duration?: number; currentTime?: number; playing?: boolean; didJustFinish?: boolean }) => {
        if (typeof st.duration === "number" && st.duration > 0) setDuration(st.duration);
        if (typeof st.currentTime === "number") setPosition(st.currentTime);
        if (st.didJustFinish) { setPosition(0); setPlaying(false); }
      };
      try { p.addListener("playbackStatusUpdate", read); } catch { /* مفيش مستمع */ }
      setPlayer(p);
      const d = (p as unknown as { duration?: number }).duration;
      if (typeof d === "number" && d > 0) setDuration(d);
    } catch {
      setFailed(true);
    }
    return () => {
      try { p?.release(); } catch { /* اتقفل */ }
    };
  }, [url]);

  // المشغّل ساعات بيرجّع المدة صفر (خصوصًا m4a من الشبكة) فبنقرا الملف نفسه زي الفيديو.
  useEffect(() => {
    if (!url || duration > 0) return;
    let active = true;
    const t = setInterval(() => {
      let d = 0;
      try { d = player?.duration ?? 0; } catch { d = 0; }
      if (d > 0) { setDuration(d); return; }
      void probeVideoDuration(url).then((probed) => { if (active && probed > 0) setDuration(probed); }).catch(() => undefined);
    }, 1500);
    return () => { active = false; clearInterval(t); };
  }, [duration, player, url]);

  const toggle = async () => {
    if (!url) return;
    try {
      await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false, allowsRecording: false }).catch(() => undefined);
      if (!playing || !player) {
        if (stopActive) { try { stopActive(); } catch { /* اتقفل */ } }
        stopActive = () => { try { player?.pause(); } catch { /* */ } setPlaying(false); };
      }
      if (!player) return;
      if (playing) {
        player.pause();
        setPlaying(false);
      } else {
        player.play();
        setPlaying(true);
        onPlayed?.();
      }
    } catch {
      setFailed(true);
    }
  };

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(`vn:tr:${path}`).then((v) => { if (active && v) setTr(v); }).catch(() => undefined);
    return () => { active = false; };
  }, [path]);

  async function transcribe() {
    if (tr || trBusy || !url) return;
    setTrBusy(true);
    try {
      const r = await invokeChain(["ai-stt2", "transcribe"], { path });
      const text = r?.text ?? "";
      if (!text) return;
      setTr(text);
      void AsyncStorage.setItem(`vn:tr:${path}`, text).catch(() => undefined);
    } catch {
      /* التفريغ اختياري */
    } finally {
      setTrBusy(false);
    }
  }

  return (
    <View style={styles.wrapCol}>
    <Pressable style={[styles.row, onGold && styles.rowGold]} onPress={() => void toggle()} disabled={!url || failed} accessibilityLabel={label}>
      <View style={[styles.iconWrap, onGold && styles.iconGold]}>
        {!url ? (
          <ActivityIndicator size="small" color={colors.goldText} />
        ) : (
          <Ionicons name={failed ? "alert-circle" : playing ? "pause" : "play"} size={16} color={onGold ? "#F2C85B" : colors.ink} />
        )}
      </View>
      <View style={styles.wave}>
        {(onGold ? [6, 12, 8, 16, 10, 14, 7, 12, 9, 15, 8, 11, 13, 7, 10] : [6, 12, 8, 16, 10, 14, 7, 12, 9, 15, 8, 11]).map((h, i) => (
          <View key={i} style={[styles.bar, onGold && { backgroundColor: "#1A1400", width: 2.5 }, { height: h, opacity: playing ? 0.95 : 0.55 }]} />
        ))}
      </View>
      <Text style={[styles.label, onGold && { color: "#1A1400" }]}>
        {failed ? "الصوت مش متاح" : playing ? (duration > 0 ? `${fmt(position)} / ${fmt(duration)}` : fmt(position)) : duration > 0 ? fmt(duration) : "…"}
      </Text>
      <Pressable
        onPress={() => {
          const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
          setRate(next);
          try { player?.setPlaybackRate(next); } catch { /* لسه ما اتشغلش */ }
        }}
        hitSlop={8}
        style={[styles.speed, onGold && { backgroundColor: "rgba(0,0,0,0.12)" }]}
        accessibilityLabel={`سرعة التشغيل ×${rate}`}
      >
        <Text style={[styles.speedText, onGold && { color: "#1A1400" }]}>×{rate}</Text>
      </Pressable>
    </Pressable>
    {!!tr && !trHidden && <Text style={[styles.trText, onGold && { color: "#1A1400" }]}>{tr}</Text>}
    <View style={styles.trRow}>
      {!tr ? (
        <Pressable onPress={() => void transcribe()} disabled={trBusy || !url} style={[styles.trBtn, onGold && { backgroundColor: "rgba(0,0,0,0.12)" }]} accessibilityLabel="تفريغ الرسالة الصوتية">
          <Ionicons name="document-text-outline" size={13} color={onGold ? "#1A1400" : colors.goldText} />
          <Text style={[styles.trBtnText, onGold && { color: "#1A1400" }]}>{trBusy ? "بيفرّغ…" : "تفريغ"}</Text>
        </Pressable>
      ) : (
        <Pressable onPress={() => setTrHidden((h) => !h)} style={[styles.trBtn, onGold && { backgroundColor: "rgba(0,0,0,0.12)" }]} accessibilityLabel={trHidden ? "عرض التفريغ" : "إخفاء التفريغ"}>
          <Ionicons name={trHidden ? "eye-outline" : "eye-off-outline"} size={13} color={onGold ? "#1A1400" : colors.goldText} />
          <Text style={[styles.trBtnText, onGold && { color: "#1A1400" }]}>{trHidden ? "عرض التفريغ" : "إخفاء التفريغ"}</Text>
        </Pressable>
      )}
      <Pressable
        onPress={() => { if (url) void downloadCommentMedia(url, "m4a"); }}
        hitSlop={8}
        style={[styles.trBtn, onGold && { backgroundColor: "rgba(0,0,0,0.12)" }]}
        accessibilityLabel="تنزيل"
      >
        <Ionicons name="download-outline" size={13} color={onGold ? "#1A1400" : colors.goldText} />
        <Text style={[styles.trBtnText, onGold && { color: "#1A1400" }]}>تنزيل</Text>
      </Pressable>
    </View>
    </View>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface2, borderRadius: 14, padding: 8, paddingHorizontal: 10 },
  rowGold: { backgroundColor: "transparent", padding: 0, paddingHorizontal: 0, gap: 8 },
  iconGold: { backgroundColor: "#14110A", width: 40, height: 40, borderRadius: 20 },
  iconWrap: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  wave: { flexDirection: "row-reverse", alignItems: "center", gap: 2, flex: 1, minWidth: 74, height: 20 },
  bar: { width: 3, borderRadius: 2, backgroundColor: colors.gold },
  label: { color: colors.text, fontSize: 11.5 },
  speed: { minWidth: 32, height: 26, borderRadius: 13, backgroundColor: colors.surface3, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  speedText: { color: colors.goldText, fontSize: 11, fontWeight: "bold" },
  wrapCol: { flexDirection: "column", gap: 6 },
  trText: { color: colors.text, fontSize: 12, lineHeight: 19, textAlign: "right" },
  trRow: { flexDirection: "row-reverse", gap: 6 },
  trBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 5, backgroundColor: colors.surface3, borderRadius: 11, paddingHorizontal: 9, minHeight: 24 },
  trBtnText: { color: colors.goldText, fontSize: 11, fontWeight: "bold" },
})));
