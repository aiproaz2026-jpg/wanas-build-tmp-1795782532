import * as SecureStoreNative from "expo-secure-store";
import { Platform } from "react-native";

/** على الموبايل SecureStore. على الويب (أو لو فشل) localStorage، عشان الـPIN يشتغل في كل مكان. */
const mem: Record<string, string> = {};
const ls = (): Storage | null => { try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; } };
const SecureStore = {
  async getItemAsync(k: string): Promise<string | null> {
    if (Platform.OS !== "web") { try { return await SecureStoreNative.getItemAsync(k); } catch { /* fall through */ } }
    return ls()?.getItem(k) ?? mem[k] ?? null;
  },
  async setItemAsync(k: string, v: string): Promise<void> {
    if (Platform.OS !== "web") { try { await SecureStoreNative.setItemAsync(k, v); return; } catch { /* fall through */ } }
    mem[k] = v; try { ls()?.setItem(k, v); } catch { /* memory only */ }
  },
  async deleteItemAsync(k: string): Promise<void> {
    delete mem[k];
    try { ls()?.removeItem(k); } catch { /* ignore */ }
    if (Platform.OS !== "web") { try { await SecureStoreNative.deleteItemAsync(k); } catch { /* ignore */ } }
  },
};

/** رمز PIN لقفل تطبيق ونس. بيتخزن مملّح ومتجزّأ (مش الرمز نفسه) في SecureStore على الجهاز بس. */
const K_HASH = "wanas.pin.hash", K_SALT = "wanas.pin.salt", K_FAIL = "wanas.pin.fail";

// SHA-256 بسيط (من غير مكتبات جديدة) + تكرار لإبطاء التخمين.
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256(bytes: Uint8Array): Uint8Array {
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const l = bytes.length, padLen = (((l + 9 + 63) >> 6) << 6);
  const m = new Uint8Array(padLen); m.set(bytes); m[l] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(padLen - 4, (l * 8) >>> 0); dv.setUint32(padLen - 8, Math.floor((l * 8) / 4294967296));
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let o = 0; o < padLen; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  const out = new Uint8Array(32), ov = new DataView(out.buffer);
  H.forEach((v, i) => ov.setUint32(i * 4, v)); return out;
}
const hex = (u: Uint8Array) => Array.from(u).map((x) => x.toString(16).padStart(2, "0")).join("");
export function hashPin(pin: string, salt: string, rounds = 3000): string {
  let cur: Uint8Array = new TextEncoder().encode(`${salt}:${pin}`);
  for (let i = 0; i < rounds; i++) cur = sha256(cur);
  return hex(cur);
}
function newSalt(): string { return Array.from({ length: 16 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, "0")).join(""); }

export async function hasPin(): Promise<boolean> { return !!(await SecureStore.getItemAsync(K_HASH).catch(() => null)); }
export function validPin(pin: string): boolean { return /^\d{4,8}$/.test(pin); }
export async function setPin(pin: string): Promise<boolean> {
  if (!validPin(pin)) return false;
  const salt = newSalt();
  await SecureStore.setItemAsync(K_SALT, salt); await SecureStore.setItemAsync(K_HASH, hashPin(pin, salt)); await SecureStore.deleteItemAsync(K_FAIL).catch(() => undefined);
  return true;
}
export async function clearPin(): Promise<void> { await Promise.all([K_HASH, K_SALT, K_FAIL].map((k) => SecureStore.deleteItemAsync(k).catch(() => undefined))); }

/** تأخير بعد الغلط: 3 محاولات حرة، وبعدها 30 ثانية ثم دقيقة ثم 5 دقايق. */
export function lockoutMs(fails: number): number { return fails < 3 ? 0 : fails < 5 ? 30000 : fails < 7 ? 60000 : 300000; }
export async function verifyPin(pin: string, now = Date.now()): Promise<{ ok: boolean; waitMs?: number }> {
  const raw = await SecureStore.getItemAsync(K_FAIL).catch(() => null);
  const st = raw ? (JSON.parse(raw) as { n: number; at: number }) : { n: 0, at: 0 };
  const wait = st.at + lockoutMs(st.n) - now;
  if (st.n >= 3 && wait > 0) return { ok: false, waitMs: wait };
  const [salt, hash] = await Promise.all([SecureStore.getItemAsync(K_SALT), SecureStore.getItemAsync(K_HASH)]);
  if (!salt || !hash) return { ok: false };
  if (hashPin(pin, salt) === hash) { await SecureStore.deleteItemAsync(K_FAIL).catch(() => undefined); return { ok: true }; }
  const n = st.n + 1; await SecureStore.setItemAsync(K_FAIL, JSON.stringify({ n, at: now })).catch(() => undefined);
  return { ok: false, waitMs: lockoutMs(n) || undefined };
}
