/** أساس المحرك الحقيقي (كلام-لكلام): توكن مؤقت من دالة `live-token` + بروتوكول WebSocket بتاع Gemini Live.
 *  المطلوب لسه: بث PCM خام من المايك (موديول native) — الملف ده بيغطي التوكن والاتصال والبروتوكول،
 *  وأي مصدر PCM بيرمي في `feed()` والتشغيل بيطلع من `onAudio`.
 *  الطبقة المجانية: الصوت داخل وخارج «Free of charge» بدون كارت، والحدود لكل مشروع (تظهر في AI Studio). */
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
