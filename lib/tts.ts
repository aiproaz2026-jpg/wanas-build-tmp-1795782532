/** قراءة صوتية لردود المساعد: ai-tts (صوت مصري m/f) وبعدين صوت الجهاز لو الخدمة وقعت.
 *  الرد بيتقسم جمل، كل جملة بتتحوّل لصوت لوحدها بالتوازي، وأول جملة بتتسمع فورًا —
 *  عشان الصوت يبدأ بدري بدل ما نستنى الرد كله يتقال. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as Speech from "expo-speech";
import * as legacyFs from "expo-file-system/legacy";
import { supabase } from "@/lib/supabase";

export type TtsVoice = "m" | "f";
export type SpeakResult = { started: boolean; firstMs: number; via: "cloud" | "device" | "none" };
const KEY = "wanas:tts:voice";
const CHUNK_MAX = 150; // حروف الجملة الواحدة قبل ما نقسم
let cur: AudioPlayer | null = null;
let curFile: string | null = null;
let gen = 0; // كل stopTts بيزوّدها، فاللي شغال بيسكت

/** آخر نتيجة للصوت (نوع الملف/الحجم/الوقت أو سبب الفشل) — بتتعرض في سطر تشخيص شاشة المكالمة. */
export let ttsDiag = "";

/** امتداد الملف من نوعه الحقيقي: الخدمة بترجّع wav كتير، وملف wav باسم .mp3 مش بيشتغل على أندرويد. */
const EXT: Record<string, string> = {
  "audio/wav": "wav", "audio/wave": "wav", "audio/x-wav": "wav", "audio/vnd.wave": "wav",
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/ogg": "ogg", "audio/opus": "ogg",
  "audio/aac": "aac", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function getTtsVoice(): Promise<TtsVoice> {
  return (await AsyncStorage.getItem(KEY).catch(() => null)) === "m" ? "m" : "f";
}
export async function setTtsVoice(v: TtsVoice): Promise<void> {
  await AsyncStorage.setItem(KEY, v).catch(() => undefined);
}

/** تسخين دوال الصوت: طلب OPTIONS بيفتح الـisolate من غير ما يستهلك أي مزوّد. */
export function warmTts(): void {
  try {
    void fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL ?? ""}/functions/v1/ai-tts`, { method: "OPTIONS" }).catch(() => undefined);
  } catch { /* مفيش نت */ }
}

export async function stopTts(): Promise<void> {
  gen++;
  try { Speech.stop(); } catch { /* مفيش صوت جهاز شغال */ }
  try { cur?.pause(); } catch { /* مفيش مشغّل */ }
  if (curFile) { const f = curFile; curFile = null; void legacyFs.deleteAsync(f, { idempotent: true }).catch(() => undefined); }
}

/** صوت الجهاز — العقد بتاع ai-tts بيرجّع fallback:"device" لما كل المزوّدين يقعوا، فبنقرا هنا. */
function deviceSpeak(text: string, onEnd: () => void): boolean {
  try {
    Speech.stop();
    Speech.speak(text, { language: "ar-EG", onDone: onEnd, onStopped: onEnd, onError: onEnd });
    ttsDiag += " dev";
    return true;
  } catch { return false; }
}

/** تقسيم الرد لجمل قصيرة: كل جملة تتولّد لوحدها وأول جملة تسمع بدري. */
export function chunkText(text: string): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return [];
  const sents = t.match(/[^.!?؟…\n]+[.!?؟…]*/g) ?? [t];
  const out: string[] = [];
  let buf = "";
  for (const raw of sents) {
    const s = raw.trim();
    if (!s) continue;
    if (!buf) buf = s;
    else if ((buf + " " + s).length <= CHUNK_MAX) buf = `${buf} ${s}`;
    else { out.push(buf); buf = s; }
  }
  if (buf) out.push(buf);
  return out.length ? out : [t.slice(0, CHUNK_MAX)];
}

/** جملة -> ملف صوتي محلي. بترجع المسار أو null لو الخدمة وقعت. */
async function synth(text: string, voice: TtsVoice): Promise<string | null> {
  try {
    const { data, error } = await supabase.functions.invoke("ai-tts", { body: { text, voice } });
    const d = data as { ok?: boolean; audio_b64?: string; mime?: string; fallback?: string } | null;
    if (error || !d?.ok || !d.audio_b64) { ttsDiag += ` tts-${d?.fallback ?? (error ? "err" : "empty")}`; return null; }
    const mime = String(d.mime ?? "audio/mpeg").split(";")[0].trim().toLowerCase();
    const ext = EXT[mime] ?? "mp3";
    const file = `${legacyFs.cacheDirectory}tts-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
    await legacyFs.writeAsStringAsync(file, d.audio_b64, { encoding: legacyFs.EncodingType.Base64 });
    return file;
  } catch (e) {
    ttsDiag += ` tts-ex:${String((e as Error)?.message ?? e).slice(0, 30)}`;
    return null;
  }
}

/** بيشغّل ملف ويستنى يخلص. false = الصوت ماشتغلش (ملف تالف/صيغة مش مدعومة). */
async function playFile(uri: string, msBudget: number): Promise<boolean> {
  let p: AudioPlayer;
  try {
    if (cur) { p = cur; p.replace({ uri }); } else { p = createAudioPlayer({ uri }); cur = p; }
  } catch { return false; }
  let finished = false;
  let sub: { remove: () => void } | null = null;
  try {
    sub = p.addListener("playbackStatusUpdate", (st: { didJustFinish?: boolean }) => { if (st.didJustFinish) finished = true; });
  } catch { /* مفيش أحداث: بنعتمد على المهلة */ }
  try { p.play(); } catch { sub?.remove(); return false; }
  // لو مابدأش خلال ٢.٥ ثانية يبقى الملف مش هيتشغّل (نفس مشكلة wav باسم mp3)
  let started = false;
  for (let i = 0; i < 25; i++) {
    if (p.playing || (p.currentTime ?? 0) > 0) { started = true; break; }
    if (finished) { started = true; break; }
    await sleep(100);
  }
  if (started) {
    const end = Date.now() + msBudget;
    while (!finished && Date.now() < end) await sleep(120);
  }
  try { p.pause(); } catch { /* خلص خلاص */ }
  sub?.remove();
  return started;
}

/** بيقول النص جمل جمل. onEnd بتتنادى لما يخلص أو يفشل أو يتوقف. */
export async function speakStream(text: string, onEnd: () => void): Promise<SpeakResult> {
  const t0 = Date.now();
  await stopTts();
  const g = gen;
  const clean = text.replace(/\s+/g, " ").trim().slice(0, 1200);
  if (!clean) return { started: false, firstMs: 0, via: "none" };
  const voice = await getTtsVoice();
  const chunks = chunkText(clean);
  const files: (string | null)[] = new Array(chunks.length).fill(null);
  let ended = false;
  const finish = () => { if (!ended) { ended = true; onEnd(); } };

  // أول جملة الأول لوحدها: أهم حاجة إن الصوت يبدأ بدري
  files[0] = await synth(chunks[0], voice);
  if (g !== gen) return { started: false, firstMs: Date.now() - t0, via: "none" };
  if (!files[0]) {
    const dev = deviceSpeak(clean, finish);
    ttsDiag = `tts:device:${Date.now() - t0}ms`;
    return { started: dev, firstMs: Date.now() - t0, via: dev ? "device" : "none" };
  }
  // الباقي بالتوازي وهو بيسمع أول جملة (بحد أقصى ٤ طلبات في نفس الوقت)
  const rest = chunks.map((c, i) => i).slice(1);
  const queue = [...rest];
  const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
    for (;;) {
      const i = queue.shift();
      if (i === undefined || g !== gen) return;
      files[i] = await synth(chunks[i], voice);
    }
  });
  void Promise.all(workers);

  try {
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, shouldRouteThroughEarpiece: false }).catch(() => undefined);
    let firstMs = -1;
    for (let i = 0; i < chunks.length; i++) {
      if (g !== gen) break;
      // نستنى الجملة دي تتحوّل لصوت (لو لسه بتتولد)
      let waited = 0;
      while (!files[i] && waited < 15000) { await sleep(120); waited += 120; if (g !== gen) break; }
      const f = files[i];
      if (!f) {
        // جملة فشلت: نكمّل الباقي بصوت الجهاز بدل ما نسكت في نص الكلام
        const restTxt = chunks.slice(i).join(" ");
        deviceSpeak(restTxt, finish);
        ttsDiag += ` rest-dev`;
        return { started: firstMs >= 0, firstMs: firstMs < 0 ? Date.now() - t0 : firstMs, via: firstMs < 0 ? "device" : "cloud" };
      }
      const est = Math.min(60000, 4000 + chunks[i].length * 110);
      const ok = await playFile(f, est);
      if (ok && firstMs < 0) { firstMs = Date.now() - t0; ttsDiag = `tts:${chunks.length}ch first=${firstMs}ms`; }
      if (!ok && firstMs < 0) {
        // الملف اتولد بس ماشتغلش (صيغة مش مدعومة): صوت الجهاز فورًا
        const restTxt = chunks.slice(i).join(" ");
        deviceSpeak(restTxt, finish);
        ttsDiag += ` play-fail-dev`;
        return { started: false, firstMs: Date.now() - t0, via: "device" };
      }
      void legacyFs.deleteAsync(f, { idempotent: true }).catch(() => undefined);
    }
    if (g === gen) finish();
    return { started: firstMs >= 0, firstMs: firstMs < 0 ? Date.now() - t0 : firstMs, via: "cloud" };
  } catch {
    deviceSpeak(clean, finish);
    return { started: false, firstMs: Date.now() - t0, via: "device" };
  }
}

/** توافق قديم: نفس speakStream بترجع boolean. */
export async function speakTts(text: string, onEnd: () => void): Promise<boolean> {
  const r = await speakStream(text, onEnd);
  return r.started;
}
