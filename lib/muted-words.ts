import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/** كلمات مكتومة (محلية على الجهاز): أي منشور في الرئيسية فيه الكلمة دي بيتخفي من عندك بس. */
const KEY = "wanas-muted-words-v1";
let cache: string[] | null = null;

async function readRaw(): Promise<string | null> {
  try {
    if (Platform.OS === "web") return typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    return await SecureStore.getItemAsync(KEY);
  } catch { return null; }
}
async function writeRaw(v: string): Promise<void> {
  try {
    if (Platform.OS === "web") { if (typeof localStorage !== "undefined") localStorage.setItem(KEY, v); return; }
    await SecureStore.setItemAsync(KEY, v);
  } catch { /* مش حرج */ }
}
const norm = (s: string) => s.trim().toLowerCase();

export async function loadMutedWords(): Promise<string[]> {
  if (cache) return cache;
  try {
    const raw = await readRaw();
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    cache = Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string").slice(0, 60) : [];
  } catch { cache = []; }
  return cache;
}
export async function saveMutedWords(words: string[]): Promise<string[]> {
  const uniq = Array.from(new Set(words.map(norm).filter(Boolean))).slice(0, 60);
  cache = uniq;
  await writeRaw(JSON.stringify(uniq));
  return uniq;
}
export function hasMutedWord(text: string | null | undefined, words: string[]): boolean {
  if (!text || !words.length) return false;
  const t = text.toLowerCase();
  // الكلمات ممكن تكون محفوظة بحروف كابيتال (نسخة قديمة أو مزامنة) — المقارنة لازم تكون موحّدة الحالة.
  return words.some((w) => typeof w === "string" && !!w && t.includes(w.toLowerCase()));
}
