import { Platform } from "react-native";

/**
 * وضع الرنين (أندرويد): أصوات الواجهة (تبويبات، تفاعلات، تكّات) ما تشتغلش خالص لو الموبايل صامت أو على الاهتزاز.
 * بنقرا الوضع من react-native-volume-manager ونتابع تغييره. لو الموديول مش موجود أو الوضع لسه مش معروف بنسمح.
 * على iOS زرار الصامت بيتحكم فيه جلسة الصوت (playsInSilentMode:false).
 */
type VM = {
  getRingerMode: () => Promise<number | undefined>;
  addRingerListener: (cb: (e: { isMuted?: boolean; mode?: number }) => void) => unknown;
};
let vm: VM | null = null;
try {
  if (Platform.OS === "android") {
    const m = require("react-native-volume-manager") as { VolumeManager?: VM } & Partial<VM>;
    vm = (m.VolumeManager ?? (m as VM)) || null;
  }
} catch { vm = null; }

let mode: number | undefined; // 0 صامت · 1 اهتزاز · 2 عادي
let lastRead = 0;
let listening = false;

function refresh() {
  if (!vm) return;
  const now = Date.now();
  if (now - lastRead < 1500) return;
  lastRead = now;
  void vm.getRingerMode().then((m) => { if (typeof m === "number") mode = m; }).catch(() => undefined);
}

export function initRinger() {
  if (!vm || listening) return;
  listening = true;
  refresh();
  try {
    vm.addRingerListener((e) => {
      if (typeof e?.mode === "number") mode = e.mode;
      else refresh();
    });
  } catch { /* بنكمّل بالقراءة الدورية */ }
}

/** true = مسموح نشغّل صوت واجهة دلوقتي. */
export function uiSoundAllowed(): boolean {
  if (!vm) return true;
  initRinger();
  refresh();
  return mode === undefined || mode === 2;
}
