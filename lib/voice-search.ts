/** بحث صوتي (expo-speech-recognition). لو الموديول مش متاح (ويب/بناء قديم) بيرجع false من غير ما يكسر التطبيق. */
type Handlers = { onText: (t: string, final: boolean) => void; onEnd: () => void; onError: (m: string) => void };
let mod: typeof import("expo-speech-recognition") | null = null;
try { mod = require("expo-speech-recognition"); } catch { mod = null; }

export async function startVoiceSearch(h: Handlers): Promise<boolean> {
  const M = mod?.ExpoSpeechRecognitionModule;
  if (!M) { h.onError("البحث الصوتي محتاج نسخة التطبيق الجديدة."); return false; }
  const perm = await M.requestPermissionsAsync();
  if (!perm.granted) { h.onError("محتاج إذن الميكروفون للبحث الصوتي."); return false; }
  const subs = [
    M.addListener("result", (e: { results: { transcript: string }[]; isFinal: boolean }) => h.onText(e.results?.[0]?.transcript ?? "", e.isFinal)),
    M.addListener("error", (e: { message?: string }) => h.onError(e.message ?? "تعذّر التعرف على الصوت")),
    M.addListener("end", () => { subs.forEach((s) => s.remove()); h.onEnd(); }),
  ];
  M.start({ lang: "ar-EG", interimResults: true });
  return true;
}
export function stopVoiceSearch() { try { mod?.ExpoSpeechRecognitionModule?.stop(); } catch { /* ignore */ } }
