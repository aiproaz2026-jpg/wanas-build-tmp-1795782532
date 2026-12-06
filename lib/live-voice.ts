/** أساس المحرك الحقيقي (كلام-لكلام): توكن مؤقت من دالة `live-token` + بروتوكول WebSocket بتاع Gemini Live.
 *  المطلوب لسه: بث PCM خام من المايك (موديول native) — الملف ده بيغطي التوكن والاتصال والبروتوكول،
 *  وأي مصدر PCM بيرمي في `feed()` والتشغيل بيطلع من `onAudio`.
 *  الطبقة المجانية: الصوت داخل وخارج «Free of charge» بدون كارت، والحدود لكل مشروع (تظهر في AI Studio). */
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import * as legacyFs from "expo-file-system/legacy";
import { supabase } from "@/lib/supabase";

const WS = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
const IN_RATE = 16000; // PCM16 أحادي
const OUT_RATE = 24000;

export type LiveEvents = {
  /** PCM16 أحادي 24k جاهز للتشغيل */
  onAudio: (pcm: Uint8Array) => void;
  /** نص الرد (لو الموديل رجّعه مع الصوت) */
  onText?: (t: string) => void;
  /** خلص دوره — دلوقتي يقدر يسمع */
  onTurnEnd: () => void;
  onError: (msg: string) => void;
};

export type LiveSession = {
  /** بيبعت شريحة PCM16/16k من المايك */
  feed: (pcm: Uint8Array) => void;
  /** يقاطع المساعد فورًا (barge-in) */
  interrupt: () => void;
  close: () => void;
};

const b64 = (u: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** بيفتح جلسة Live. بيرجع null لو التوكن مش متاح (ساعتها الشاشة تكمل على المسار العادي). */
export async function openLive(ev: LiveEvents, systemHint?: string): Promise<LiveSession | null> {
  const { data, error } = await supabase.functions.invoke("live-token", { body: {} });
  const d = data as { ok?: boolean; token?: string; model?: string } | null;
  if (error || !d?.ok || !d.token) { ev.onError("المحرك المباشر مش متاح — بنكمل على المسار العادي."); return null; }
  let ws: WebSocket;
  try {
    ws = new WebSocket(`${WS}?access_token=${encodeURIComponent(d.token)}`);
  } catch (e) {
    ev.onError(String((e as Error)?.message ?? e));
    return null;
  }
  ws.onopen = () => {
    ws.send(JSON.stringify({
      setup: {
        model: `models/${d.model ?? "gemini-3.8-live"}`,
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } } },
        systemInstruction: { parts: [{ text: systemHint ?? "اتكلم مصري بسيط وردود قصيرة، إنت مساعد ونس." }] },
        realtimeInputConfig: { automaticActivityDetection: { disabled: false } },
      },
    }));
  };
  ws.onmessage = async (m) => {
    try {
      const txt = typeof m.data === "string" ? m.data : await (m.data as Blob).text();
      const msg = JSON.parse(txt) as {
        serverContent?: { modelTurn?: { parts?: { inlineData?: { mimeType?: string; data?: string }; text?: string }[] }; turnComplete?: boolean; interrupted?: boolean };
      };
      const sc = msg.serverContent;
      if (!sc) return;
      for (const p of sc.modelTurn?.parts ?? []) {
        if (p.inlineData?.data) ev.onAudio(unb64(p.inlineData.data));
        if (p.text) ev.onText?.(p.text);
      }
      if (sc.interrupted) ev.onTurnEnd();
      if (sc.turnComplete) ev.onTurnEnd();
    } catch { /* رسالة مش مفهومة */ }
  };
  ws.onerror = () => ev.onError("الاتصال بالمحرك اتقطع.");
  ws.onclose = () => ev.onTurnEnd();
  return {
    feed: (pcm) => {
      if (ws.readyState !== 1) return;
      ws.send(JSON.stringify({ realtimeInput: { mediaChunks: [{ mimeType: `audio/pcm;rate=${IN_RATE}`, data: b64(pcm) }] } }));
    },
    interrupt: () => {
      if (ws.readyState !== 1) return;
      ws.send(JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text: "توقف" }] }], turnComplete: true } }));
    },
    close: () => { try { ws.close(); } catch { /* مقفول */ } },
  };
}

export const LIVE_RATES = { IN_RATE, OUT_RATE };

/** ترويسة WAV لـPCM16 أحادي — بنلفّ بيها شرايح صوت الموديل عشان تتشغّل كملف عادي. */
function wav(pcm: Uint8Array, rate = OUT_RATE): Uint8Array {
  const h = new DataView(new ArrayBuffer(44));
  const w = (o: number, t: string) => { for (let i = 0; i < t.length; i++) h.setUint8(o + i, t.charCodeAt(i)); };
  w(0, "RIFF"); h.setUint32(4, 36 + pcm.length, true); w(8, "WAVE"); w(12, "fmt ");
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true);
  w(36, "data"); h.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(new Uint8Array(h.buffer), 0); out.set(pcm, 44); return out;
}
const b64bytes = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

/** طابور تشغيل صوت الموديل: بيجمّع ~٢٤٠ms ويشغّلها ورا بعض بمشغّل واحد عشان مفيش فجوة مسموعة. */
export function createLivePlayer() {
  let buf: Uint8Array[] = [];
  let bytes = 0;
  let playing = false;
  let stopped = false;
  let player: AudioPlayer | null = null;
  const queue: string[] = [];
  const flushAt = OUT_RATE * 2 * 0.24; // ٢٤٠ms من PCM16

  async function playNext(): Promise<void> {
    if (playing) return;
    playing = true;
    while (!stopped && queue.length) {
      const f = queue.shift() as string;
      try {
        if (!player) player = createAudioPlayer({ uri: f }); else player.replace({ uri: f });
        player.play();
        const ms = 3000;
        const t0 = Date.now();
        while (!stopped && Date.now() - t0 < ms && (player.playing || (player.currentTime ?? 0) > 0)) await new Promise((r) => setTimeout(r, 60));
      } catch { /* ملف تالف */ }
      void legacyFs.deleteAsync(f, { idempotent: true }).catch(() => undefined);
    }
    playing = false;
  }

  return {
    push(pcm: Uint8Array) {
      if (stopped) return;
      buf.push(pcm); bytes += pcm.length;
      if (bytes < flushAt) return;
      const all = new Uint8Array(bytes); let o = 0;
      for (const c of buf) { all.set(c, o); o += c.length; }
      buf = []; bytes = 0;
      const file = `${legacyFs.cacheDirectory}live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.wav`;
      void legacyFs.writeAsStringAsync(file, b64bytes(wav(all)), { encoding: legacyFs.EncodingType.Base64 })
        .then(() => { queue.push(file); void playNext(); })
        .catch(() => undefined);
    },
    get busy() { return playing || queue.length > 0; },
    /** barge-in: بيسكت فورًا ويفضي الطابور */
    stop() {
      queue.length = 0; buf = []; bytes = 0;
      try { player?.pause(); } catch { /* مفيش صوت */ }
    },
    close() {
      stopped = true;
      queue.length = 0; buf = []; bytes = 0;
      try { player?.pause(); player?.remove(); } catch { /* مفيش مشغّل */ }
      player = null;
    },
  };
}

/** إعدادات مايك المحرك: الشاشة بتستخدم useAudioStream من expo-audio بالخيارات دي. */
export const MIC_OPTS = { sampleRate: IN_RATE, channels: 1, encoding: "int16" as const };
