/**
 * حزم اللغات القابلة للتنزيل: i18n/<lang>.json في bucket عام على Supabase Storage.
 * الشكل: { v: رقم نسخة, d: { نص عربي: ترجمة } }. وفيه manifest.json = { <lang>: v }.
 * بتتخزن على الجهاز، وأي فشل في الشبكة ما بيعطّلش الواجهة (بنفضل على المضمّن + الإنجليزي).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { applyPack } from "./i18n-runtime";

const BASE = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? "https://jsahypfghttityckdkpu.supabase.co") + "/storage/v1/object/public/i18n";
const key = (l: string) => `wanas.i18n.pack.${l}`;

async function getJson(url: string, ms = 8000): Promise<any | null> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    const r = await fetch(url, { signal: ctl.signal });
    clearTimeout(t);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** يطبّق الحزمة المخزنة محليًا فورًا (من غير شبكة). بيرجّع نسختها (0 لو مفيش). */
export async function applyCachedPack(lang: string): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(key(lang));
    if (!raw) return 0;
    const { v, d } = JSON.parse(raw);
    return applyPack(lang, d) > 0 ? Number(v) || 0 : 0;
  } catch {
    return 0;
  }
}

/** يشوف الـmanifest، ولو فيه نسخة أحدث ينزّلها ويطبّقها. بيرجّع true لو الحزمة اتغيّرت. */
export async function refreshPack(lang: string, haveVersion: number): Promise<boolean> {
  if (lang === "ar") return false;
  const man = await getJson(`${BASE}/manifest.json?t=${Date.now()}`);
  const remote = Number(man?.[lang] ?? 0);
  if (!remote || remote <= haveVersion) return false;
  const pack = await getJson(`${BASE}/${lang}.json?v=${remote}`, 15000);
  if (!pack?.d || applyPack(lang, pack.d) === 0) return false;
  await AsyncStorage.setItem(key(lang), JSON.stringify({ v: remote, d: pack.d })).catch(() => {});
  return true;
}
