/** تفريغ مستمر من مايك الجهاز (expo-speech-recognition) للمكالمة الصوتية.
 *  الميزة: النص بيطلع كلمة كلمة قبل ما يسكت خالص، فالرد يبدأ بدري بدل ما نستنى
 *  تسجيل كامل + رفع + تفريغ على السيرفر. ولو الموديول مش متاح، الشاشة بترجع للمسار القديم. */
type Mod = typeof import("expo-speech-recognition");
let mod: Mod | null = null;
try { mod = require("expo-speech-recognition"); } catch { mod = null; }

export type StreamHandlers = {
  /** نص مؤقت بيتغير وهو بيتكلم */
  onPartial: (text: string) => void;
  /** نص نهائي: سكت أو خلّص */
  onFinal: (text: string) => void;
  /** المحرّك وقف من نفسه من غير نص نهائي */
  onEnd: () => void;
  onError: (msg: string) => void;
};

let subs: { remove: () => void }[] = [];
let running = false;

export function streamAvailable(): boolean {
  return !!mod?.ExpoSpeechRecognitionModule;
}

/** بيبدأ الاستماع المستمر. بيرجع false لو مش متاح أو الإذن مرفوض. */
export async function startStream(h: StreamHandlers): Promise<boolean> {
  const M = mod?.ExpoSpeechRecognitionModule;
  if (!M) { h.onError("التفريغ المباشر مش متاح في النسخة دي."); return false; }
  const perm = await M.requestPermissionsAsync();
  if (!perm.granted) { h.onError("اسمح بالميكروفون عشان نتكلم."); return false; }
  stopStream();
  subs = [
    M.addListener("result", (e: { results?: { transcript?: string }[]; isFinal?: boolean }) => {
      const t = String(e.results?.[0]?.transcript ?? "").trim();
      if (!t) return;
      if (e.isFinal) h.onFinal(t); else h.onPartial(t);
    }),
    M.addListener("error", (e: { message?: string; error?: string }) => h.onError(String(e?.message ?? e?.error ?? "تعذّر التعرف على الصوت"))),
    M.addListener("end", () => { if (running) h.onEnd(); }),
  ];
  try {
    M.start({ lang: "ar-EG", interimResults: true, continuous: true, maxAlternatives: 1 });
    running = true;
    return true;
  } catch (e) {
    h.onError(String((e as Error)?.message ?? e));
    return false;
  }
}

export function stopStream(): void {
  running = false;
  try { mod?.ExpoSpeechRecognitionModule?.stop(); } catch { /* مش شغال */ }
  try { mod?.ExpoSpeechRecognitionModule?.abort(); } catch { /* مش شغال */ }
  subs.forEach((s) => s.remove());
  subs = [];
}
