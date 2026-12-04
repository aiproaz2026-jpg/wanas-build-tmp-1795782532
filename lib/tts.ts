/** قراءة صوتية لردود المساعد: ai-tts (صوت مصري m/f) وبعدين تشغيل من ملف مؤقت. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as legacyFs from "expo-file-system/legacy";
import { supabase } from "@/lib/supabase";

export type TtsVoice = "m" | "f";
const KEY = "wanas:tts:voice";
let cur: AudioPlayer | null = null;
let curFile: string | null = null;

export async function getTtsVoice(): Promise<TtsVoice> {
  return (await AsyncStorage.getItem(KEY).catch(() => null)) === "m" ? "m" : "f";
}
export async function setTtsVoice(v: TtsVoice): Promise<void> {
  await AsyncStorage.setItem(KEY, v).catch(() => undefined);
}

export async function stopTts(): Promise<void> {
  try { cur?.pause(); cur?.remove(); } catch { /* مفيش مشغّل */ }
  cur = null;
  if (curFile) { const f = curFile; curFile = null; void legacyFs.deleteAsync(f, { idempotent: true }).catch(() => undefined); }
}

/** بترجع true لو الصوت اشتغل فعلاً. onEnd بتتنادى لما يخلص. */
export async function speakTts(text: string, onEnd: () => void): Promise<boolean> {
  await stopTts();
  const clean = text.replace(/\s+/g, " ").trim().slice(0, 1200);
  if (!clean) return false;
  try {
    const voice = await getTtsVoice();
    const { data, error } = await supabase.functions.invoke("ai-tts", { body: { text: clean, voice } });
    const d = data as { ok?: boolean; audio_b64?: string } | null;
    if (error || !d?.ok || !d.audio_b64) return false;
    const file = `${legacyFs.cacheDirectory}tts-${Date.now()}.mp3`;
    await legacyFs.writeAsStringAsync(file, d.audio_b64, { encoding: legacyFs.EncodingType.Base64 });
    curFile = file;
    await setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
    const p = createAudioPlayer({ uri: file });
    cur = p;
    p.addListener("playbackStatusUpdate", (st: { didJustFinish?: boolean }) => { if (st.didJustFinish) { void stopTts(); onEnd(); } });
    p.play();
    return true;
  } catch { return false; }
}
