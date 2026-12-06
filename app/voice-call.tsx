import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, Animated, Easing, Platform } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from "expo-audio";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase, SUPABASE_URL } from "@/lib/supabase";
import { setUploadsQuiet } from "@/lib/upload-global";
import { speakStream, stopTts, ttsDiag } from "@/lib/tts";
import { startStream, stopStream, streamAvailable } from "@/lib/voice-stream";
import { stripMd } from "@/lib/ai-jobs";
import { playUiSound } from "@/lib/ui-sounds";
import * as legacyFs from "expo-file-system/legacy";
import { reportCrash } from "@/lib/crash-report";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

/**
 * مكالمة صوتية مع مساعد ونس — حلقة مستمرة:
 * بيسجّل → بيحس بالسكوت (VAD من metering) → يبعت → يفرّغ → المساعد يرد → الرد يتقال بالصوت → يرجع يسجّل.
 * كل تبادل بيتسجل في محادثة المساعد (ai_chats) زي الشات العادي.
 */
type Turn = { role: "user" | "assistant"; text: string };
type RecWithMeter = { getStatus?: () => { metering?: number; isRecording?: boolean } };

const SILENCE_DB = -34; // أقل من كده = سكوت
const SPEECH_DB = -30; // أعلى من كده = كلام
const SILENCE_MS = 650; // أقل مدة سكوت بعد الكلام قبل ما نبعت (كانت ١١٠٠ = ثانية كاملة سكوت في المكالمة)
const MIN_MS = 450; // تسجيل أقصر من كده بيتشال
const MAX_MS = 45000; // سقف أمان
const FIXED_MS = 6000; // لما الجهاز ميديش قياس صوت (metering): نسجل مدة ثابتة ونبعت

/** تسخين دوال المساعد: طلب OPTIONS بيفتح الـisolate من غير ما يستهلك أي مزوّد. */
function warmFns() {
  for (const fn of ["ai-gateway", "ai-chat", "ai-tts"]) void fetch(`${SUPABASE_URL}/functions/v1/${fn}`, { method: "OPTIONS" }).catch(() => undefined);
}

export default function VoiceCallScreen() {
  useThemeContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const [phase, setPhase] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [muted, setMuted] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  // سطر تشخيص على الشاشة + بلاغ للسيرفر: طول التسجيل وحجمه وحالة الرفع ونتيجة التفريغ.
  // ظاهر عشان لو البلاغات مش واصلة من جهازه، صورة الشاشة تكفي.
  const [dbg, setDbg] = useState<string>("");
  const alive = useRef(true);
  const busy = useRef(false);
  const mutedRef = useRef(false);
  // لو التفريغ المباشر فشل مرتين (محرّك الجهاز مش متاح/مش متصل) بنرجع لمسار التسجيل العادي لوحده
  const streamOk = useRef(true);
  mutedRef.current = muted;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.in(Easing.ease), useNativeDriver: true }),
      ]),
    );
    if (phase === "speaking" || phase === "thinking") loop.start();
    else { loop.stop(); pulse.setValue(0); }
    return () => loop.stop();
  }, [phase, pulse]);

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const logCall = useCallback((msg: string) => {
    const line = `${new Date().toISOString().slice(11, 19)} ${msg}`;
    console.log(`[wanas.call] ${line}`);
    setDbg(line);
    void reportCrash({ phase: "ai", message: `call: ${line}` }).catch(() => undefined);
  }, []);

  /** سقف زمني لأي خطوة — عشان الشاشة ماتفضلش «بيفكر» للأبد لو حاجة علّقت. */
  const withTimeout = useCallback(<T,>(p: Promise<T>, ms: number, msg: string): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(msg)), ms);
      p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
    });
  }, []);

  /** بيسجّل لحد ما يحس بسكوت بعد كلام، ويرجع المسار. */
  const recordTurn = useCallback(async (): Promise<string | null> => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) { setNote("اسمح بالميكروفون عشان نتكلم."); logCall("mic=denied"); return null; }
    await recorder.prepareToRecordAsync();
    recorder.record();
    setPhase("listening");
    const started = Date.now();
    let spoke = false;
    let silentSince = 0;
    let maxDb = -160;
    // بعض أجهزة أندرويد مابتوصّلش قياس الصوت (metering) خالص، فـ VAD بيفضل فاكر إن فيه سكوت
    // ومايبيعش حاجة أبدًا — المكالمة تفضل على «بيسمع» للأبد. لو مفيش قياس، بنسجل مدة ثابتة ونبعت.
    let metered = false;
    while (alive.current) {
      await wait(90);
      if (mutedRef.current) { silentSince = 0; continue; }
      let db = SILENCE_DB;
      try {
        const st = (recorder as unknown as RecWithMeter).getStatus?.();
        const m = Number(st?.metering ?? NaN);
        if (Number.isFinite(m)) { db = m; metered = true; }
      } catch { /* مفيش قياس: بنعتمد على السقف الزمني */ }
      setLevel(Math.max(0, Math.min(1, (db + 60) / 60)));
      const now = Date.now();
      if (db > maxDb) maxDb = db;
      if (db > SPEECH_DB) { if (!spoke) warmFns(); spoke = true; silentSince = 0; }
      else if (spoke && !silentSince) silentSince = now;
      const quietLong = spoke && silentSince > 0 && now - silentSince > SILENCE_MS;
      const tooLong = now - started > (metered ? MAX_MS : FIXED_MS);
      if (quietLong || tooLong) break;
    }
    try { await recorder.stop(); } catch { /* تجاهل */ }
    const uri = recorder.uri;
    const dur = Date.now() - started;
    let size = -1;
    if (uri) { try { const info = await legacyFs.getInfoAsync(uri); size = info.exists ? Number(info.size ?? -1) : -1; } catch { /* تجاهل */ } }
    if (!uri || dur < MIN_MS || (!spoke && metered)) {
      logCall(`rec=drop dur=${dur}ms size=${size} spoke=${spoke} metered=${metered} maxdb=${Math.round(maxDb)} uri=${uri ? "yes" : "none"}`);
      return null;
    }
    logCall(`rec=ok dur=${dur}ms size=${size} metered=${metered} spoke=${spoke} maxdb=${Math.round(maxDb)}`);
    return uri;
  }, [logCall, recorder]);

  const askAssistant = useCallback(async (said: string): Promise<string | null> => {
    try {
      const { data } = await supabase.functions.invoke("ai-chat", { body: { messages: [{ role: "user", content: said }], mode: "chat" } });
      const reply = String((data as { reply?: string } | null)?.reply ?? "").trim();
      return reply || null;
    } catch { return null; }
  }, []);

  /** تور بالتفريغ المباشر من مايك الجهاز: النص بيطلع كلمة كلمة، والرد بيبدأ على النص المستقر
   *  قبل ما يسكت خالص — بدل ما نسجّل ونرفع ونستنى التفريغ بعد السكوت. */
  const streamTurn = useCallback((): Promise<{ said: string; reply: string | null } | null> => {
    return new Promise((resolve) => {
      let partial = "";
      let done = false;
      let specText = "";
      let specReply: Promise<string | null> | null = null;
      let stable: ReturnType<typeof setTimeout> | null = null;
      const cap = setTimeout(() => finish(partial), 20000);
      function finish(text: string) {
        if (done) return;
        done = true;
        if (stable) clearTimeout(stable);
        clearTimeout(cap);
        stopStream();
        const t = text.replace(/\s+/g, " ").trim();
        if (!t) { resolve(null); return; }
        // لو النص النهائي هو نفسه اللي بدأنا عليه بدري، بنستخدم الرد اللي اتبنى بالفعل
        const p = specReply && specText && (t === specText || t.startsWith(specText)) ? specReply : askAssistant(t);
        void p.then((reply) => resolve({ said: t, reply })).catch(() => resolve({ said: t, reply: null }));
      }
      void startStream({
        onPartial: (t) => {
          partial = t;
          if (stable) clearTimeout(stable);
          stable = setTimeout(() => {
            if (done || specReply || partial.trim().length < 3) return;
            specText = partial;
            const t0 = Date.now();
            specReply = askAssistant(specText);
            void specReply.then(() => logCall(`spec=${Date.now() - t0}ms len=${specText.length}`)).catch(() => undefined);
          }, 700);
        },
        onFinal: (t) => finish(t),
        onEnd: () => finish(partial),
        onError: (m) => { logCall(`stream-err=${m.slice(0, 30)}`); finish(partial); },
      }).then((ok) => { if (!ok) finish(""); }).catch(() => finish(""));
    });
  }, [askAssistant, logCall]);

  const loop = useCallback(async () => {
    let streamFails = 0;
    while (alive.current) {
      if (busy.current) { await wait(300); continue; }
      busy.current = true;
      try {
        if (mutedRef.current) { setPhase("idle"); await wait(400); continue; }
        setNote(null);
        let said = "";
        let reply: string | null = null;
        if (streamOk.current && streamAvailable()) {
          // المسار السريع: تفريغ مستمر من مايك الجهاز (مفيش رفع ولا دالة تفريغ في النص)
          setPhase("listening");
          const tS = Date.now();
          const turn = await streamTurn();
          if (!turn) {
            streamFails += 1;
            if (streamFails >= 2) { streamOk.current = false; logCall("stream=off fallback=record"); }
            await wait(300);
            continue;
          }
          streamFails = 0;
          said = turn.said;
          reply = turn.reply;
          logCall(`stream=${Date.now() - tS}ms len=${said.length} text=${said.slice(0, 30)}`);
        } else {
          const uri = await recordTurn();
          if (!uri) continue;
          setPhase("thinking");
          // مفيش رفع خالص: التسجيل بيتقري من الجهاز كـbase64 وبيتبعت للتفريغ على طول، والملف بيتشال بعدها.
          const stT = Date.now();
          const b64 = await legacyFs.readAsStringAsync(uri, { encoding: legacyFs.EncodingType.Base64 }).catch(() => "");
          void legacyFs.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
          if (!b64) { setNote("مش قادر أقرا التسجيل — جرّب تاني."); setPhase("listening"); continue; }
          const stt = await withTimeout(
            // ai-gateway مباشرة: نفس موديلات التفريغ اللي transcribe بيستخدمها، بس من غير storage
            supabase.functions
              .invoke("ai-gateway", { body: { pool: "speech", audio_b64: b64, mime: "audio/mp4", budget_ms: 12000 } })
              .then((r) => (r.data as { ok?: boolean; text?: string; none?: boolean; model?: string } | null) ?? null),
            20000,
            "مش قادر أسمع التسجيل — جرّب تتكلم تاني.",
          );
          said = String(stt?.text ?? "").trim();
          logCall(`stt=${Date.now() - stT}ms ${String(stt?.model ?? "-")} len=${said.length} text=${said.slice(0, 30) || "empty"}`);
          if (!said || stt?.none) { setNote("ماسمعتش كلام — اتكلم تاني."); setPhase("listening"); continue; }
        }
        setTurns((t) => [...t, { role: "user", text: said }]);
        if (!reply) {
          setPhase("thinking");
          const rpT = Date.now();
          reply = await withTimeout(askAssistant(said), 30000, "المساعد اتأخر في الرد — جرّب تاني.");
          if (!reply) { setNote("المساعد مش متاح دلوقتي."); setPhase("listening"); continue; }
          logCall(`reply=${Date.now() - rpT}ms len=${reply.length}`);
        }
        setTurns((t) => [...t, { role: "assistant", text: reply }]);
        setPhase("speaking");
        const tT = Date.now();
        // الرد بيتقسم جمل: أول جملة تتولّد وتتسمع فورًا، والباقي بيتولّد وهو بيتكلم
        const sp = await speakStream(stripMd(reply), () => undefined);
        logCall(`tts first=${sp.firstMs}ms via=${sp.via} total=${Date.now() - tT}ms ${ttsDiag}`);
        if (!sp.started) setNote("الصوت مش شغال على الجهاز دلوقتي — الرد مكتوب تحت.");
        setPhase("listening");
      } catch (e) {
        const msg = e instanceof Error && e.message ? e.message : "حصلت مشكلة في المكالمة، بنحاول تاني.";
        logCall(`err=${msg.slice(0, 60)}`);
        setNote(msg);
        setPhase("listening");
        await wait(900);
      } finally {
        busy.current = false;
      }
    }
  }, [askAssistant, logCall, recordTurn, streamTurn, withTimeout]);

  useEffect(() => {
    alive.current = true;
    setUploadsQuiet(true);
    warmFns();
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => undefined);
    void loop();
    return () => {
      alive.current = false;
      setUploadsQuiet(false);
      try { stopStream(); } catch { /* مفيش استماع شغال */ }
      void stopTts();
      void recorder.stop().catch(() => undefined);
    };
  }, [loop, recorder]);

  async function endCall() {
    alive.current = false;
    try { await stopTts(); } catch { /* تجاهل */ }
    try { await recorder.stop(); } catch { /* تجاهل */ }
    // نحفظ المكالمة في محادثة المساعد عشان تفضل في تاريخه
    if (turns.length) {
      try {
        const { data: au } = await supabase.auth.getUser();
        if (au.user) {
          const msgs = turns.map((t) => ({ role: t.role, content: t.text }));
          const first = turns.find((t) => t.role === "user")?.text ?? "مكالمة صوتية";
          await supabase.from("ai_chats").insert({ user_id: au.user.id, title: `مكالمة: ${first.slice(0, 30)}`, messages: msgs });
        }
      } catch { /* مفيش نت */ }
    }
    try { playUiSound("done"); } catch { /* تجاهل */ }
    router.back();
  }

  const stateTx = phase === "listening" ? "بيسمع…" : phase === "thinking" ? "بيفكر…" : phase === "speaking" ? "بيتكلم…" : muted ? "المايك مكتوم" : "جاهز…";

  return (
    <View style={[s.wrap, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 20 }]}>
      <Text style={s.title}>مكالمة مع مساعد ونس</Text>
      <View style={s.stage}>
        <Animated.View style={[s.ring, { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) }], opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.08] }) }]} />
        <View style={s.avatar}><Ionicons name="sparkles" size={54} color={colors.ink} /></View>
      </View>
      <Text style={s.state}>{stateTx}</Text>
      <View style={s.meter}>
        <View style={[s.meterFill, { width: `${Math.round((muted ? 0 : level) * 100)}%`, backgroundColor: phase === "listening" ? colors.gold : colors.muted }]} />
      </View>
      {!!note && <Text style={s.note}>{note}</Text>}
      {!!dbg && <Text style={s.dbg} numberOfLines={2}>{dbg}</Text>}
      <View style={s.log}>
        {turns.slice(-3).map((t, i) => (
          <Text key={i} style={[s.line, t.role === "assistant" ? s.bot : s.me]} numberOfLines={2}>{t.text}</Text>
        ))}
        {!turns.length && <Text style={s.hint}>اتكلم عادي، ولما تسكت هبعت اللي قلته وأرد عليك بالصوت.</Text>}
      </View>
      <View style={s.actions}>
        <Pressable onPress={() => { setMuted((m) => !m); }} style={[s.btn, muted && s.btnOn]} accessibilityRole="button" accessibilityLabel={muted ? "شغّل المايك" : "اكتم المايك"}>
          <Ionicons name={muted ? "mic-off" : "mic"} size={24} color={muted ? colors.ink : colors.text} />
          <Text style={[s.btnTx, muted && { color: colors.ink }]}>{muted ? "المايك مقفول" : "كتم"}</Text>
        </Pressable>
        <Pressable onPress={() => void endCall()} style={[s.btn, s.end]} accessibilityRole="button" accessibilityLabel="إنهاء المكالمة">
          <Ionicons name="call" size={26} color="#fff" />
          <Text style={[s.btnTx, { color: "#fff" }]}>إنهاء</Text>
        </Pressable>
        <Pressable onPress={() => { void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => undefined); }} style={s.btn} accessibilityRole="button" accessibilityLabel="السماعة">
          <Ionicons name="volume-high" size={24} color={colors.text} />
          <Text style={s.btnTx}>السماعة</Text>
        </Pressable>
      </View>
      {Platform.OS === "ios" && <Text style={s.hint}>على iOS المايك بيشتغل مع وضع الصامت مسموح.</Text>}
    </View>
  );
}

const s = themedStyles(() => StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.ink, alignItems: "center", paddingHorizontal: 20 },
  title: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", marginBottom: 8 },
  stage: { width: 220, height: 220, alignItems: "center", justifyContent: "center", marginTop: 10 },
  ring: { position: "absolute", width: 200, height: 200, borderRadius: 100, backgroundColor: colors.gold },
  avatar: { width: 130, height: 130, borderRadius: 65, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  state: { color: colors.text, fontSize: 18, marginTop: 6, fontFamily: "Cairo_700Bold" },
  meter: { width: "80%", height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.12)", marginTop: 14, overflow: "hidden" },
  meterFill: { height: 6, borderRadius: 3 },
  note: { color: colors.goldText, fontSize: 12, marginTop: 10, textAlign: "center" },
  dbg: { fontSize: 10, color: colors.muted, textAlign: "center", marginTop: 4 },
  log: { width: "100%", marginTop: 18, gap: 8, minHeight: 90 },
  line: { fontSize: 14, lineHeight: 22, textAlign: "right" },
  me: { color: colors.text },
  bot: { color: colors.goldText },
  hint: { color: colors.muted, fontSize: 12, textAlign: "center", lineHeight: 20 },
  actions: { flexDirection: "row-reverse", gap: 14, marginTop: "auto", alignItems: "center", justifyContent: "center", width: "100%" },
  btn: { alignItems: "center", gap: 4, backgroundColor: "rgba(255,255,255,0.10)", paddingHorizontal: 18, paddingVertical: 12, borderRadius: 18, minWidth: 84 },
  btnOn: { backgroundColor: colors.gold },
  btnTx: { color: colors.text, fontSize: 12 },
  end: { backgroundColor: colors.red, paddingHorizontal: 26 },
}));
