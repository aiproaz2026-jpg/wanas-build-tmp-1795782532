import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Dimensions, Keyboard, Platform, type LayoutChangeEvent } from "react-native";
import { runOnJS, useAnimatedKeyboard, useAnimatedReaction } from "react-native-reanimated";
import { getKeyboardInset, subscribeKeyboardInset, setNativeKeyboardPad } from "@/modules/keyboard-insets/src/keyboard-insets";
import { reportCrash } from "@/lib/crash-report";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * ارتفاع الكيبورد (dp) — مصدر واحد لكل شاشات الكتابة في التطبيق.
 *
 * الحقيقة اللي الكود مبني عليها (بدون أي شرط على إصدار أندرويد):
 *  - لين أندرويد ١٤: windowSoftInputMode=adjustResize بيصغّر الويندو، فالليوت بيتظبط لوحده.
 *  - من أندرويد ١٥ (targetSdk 35) النظام بيفرض edge-to-edge، فـ adjustResize مابيعدش
 *    بيصغّر الويندو، والمحتوى بيعدي تحت الكيبورد. لازم الـime insets.
 *  - أحداث Keyboard بتاعة react-native بترجع ٠ في الحالة دي على أجهزة كتير،
 *    فبنقرا WindowInsets.Type.ime من موديول native (modules/keyboard-insets) كأساس.
 *
 * وعشان الحالتين يشتغلوا بنفس الكود: بنحسب مقدار اللي الويندو اتصغّرت بيه فعلاً
 * (winShrink) وبنخصمه. لو النظام صغّر الويندو، الرفع بيبقى ٠ (مافيش رفع مزدوج).
 * لو ماصغّرهاش (edge-to-edge)، الرفع = ارتفاع الكيبورد.
 */

export type KeyboardState = {
  raw: number;
  shrink: number;
  lift: number;
  inset: number;
  rn: number;
  anim: number;
  winH: number;
  /** رفع احتياطي لما كل المصادر ترجع صفر والكيبورد مفتوح فعلاً (جهاز مش بيوصّل الـinsets) */
  fallback: number;
};

/**
 * آخر ارتفاع كيبورد اتقاس بنجاح على الجهاز ده (dp) — بيتحفظ عشان لو الجهاز
 * ماوصّلش الـinsets في مرة، نرفع بالرقم الحقيقي بتاعه هو مش برقم تخمين.
 */
let lastGoodKb = 0;
const LAST_GOOD_KEY = "wanas:kb:last-good";
void (async () => {
  try {
    const raw = await AsyncStorage.getItem(LAST_GOOD_KEY);
    const n = Number(raw);
    if (Number.isFinite(n) && n > 120 && n < 900) lastGoodKb = Math.round(n);
  } catch { /* مافيش قيمة محفوظة، عادي */ }
})();
async function saveLastGood(h: number) {
  try { await AsyncStorage.setItem(LAST_GOOD_KEY, String(h)); } catch { /* مش مشكلة */ }
}

/** الرفع الافتراضي لو الجهاز عمره ما بعت قياس: نسبة من ارتفاع الشاشة. */
function defaultKb(): number {
  return Math.max(220, Math.min(340, Math.round(baseH * 0.42)));
}

const EMPTY: KeyboardState = { raw: 0, shrink: 0, lift: 0, inset: 0, rn: 0, anim: 0, winH: 0, fallback: 0 };
let state: KeyboardState = EMPTY;

const listeners = new Set<() => void>();
let lastReportAt = 0;

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function getSnapshot() {
  return state;
}

function commit(next: Partial<KeyboardState>) {
  const merged: KeyboardState = { ...state, ...next };
  if (
    merged.raw === state.raw && merged.shrink === state.shrink && merged.lift === state.lift &&
    merged.inset === state.inset && merged.rn === state.rn && merged.anim === state.anim && merged.winH === state.winH &&
    merged.fallback === state.fallback
  ) return;
  state = merged;
  if (merged.raw > 0 && merged.raw !== lastGoodKb) { lastGoodKb = merged.raw; void saveLastGood(merged.raw); }
  // سطر تشخيص واحد لكل تغيير — بيبان في logcat بـ tag ReactNativeJS
  console.log(`[wanas.kb] ime=${merged.raw} shrink=${merged.shrink} lift=${merged.lift} inset=${merged.inset} rn=${merged.rn} anim=${merged.anim} win=${merged.winH}`);
  // وبنسجّل نفس الأرقام على السيرفر (مرة كل ٢٠ ثانية كتير) عشان نعرف حالة أي جهاز بنشتكي منه
  const nowMs = Date.now();
  if (nowMs - lastReportAt > 20000 && (merged.raw > 0 || state.raw === 0)) {
    lastReportAt = nowMs;
    const dim = Dimensions.get('window');
    void reportCrash({ phase: 'launch', message: `kb: ime=${merged.raw} rn=${merged.rn} anim=${merged.anim} inset=${merged.inset} shrink=${merged.shrink} lift=${merged.lift} win=${merged.winH} dim=${Math.round(dim.height)}x${Math.round(dim.width)}` }).catch(() => undefined);
  }
  listeners.forEach((fn) => fn());
}

// ---- قياس الويندو: عشان نعرف النظام صغّرها ولا لأ ----
const initial = Dimensions.get("window");
let baseH = Math.round(initial.height);
let baseW = Math.round(initial.width);
let winShrink = 0;

function readWindow(dim: { window: { width: number; height: number } }) {
  const w = Math.round(dim.window.width);
  const h = Math.round(dim.window.height);
  if (Math.abs(w - baseW) > 1) {
    baseW = w;
    baseH = h;
  }
  if (h > baseH) baseH = h;
  winShrink = Math.max(0, baseH - h);
}

const dimSub = Dimensions.addEventListener("change", readWindow);
setTimeout(() => { try { readWindow({ window: Dimensions.get("window") }); } catch { /* noop */ } }, 600);

/** أي رقم أكبر من ٨٠٪ من الشاشة غالبًا بيكسلات مش dp أو قياس غلط — بنرفضه. */
function sane(v: number): number {
  const n = Math.round(v || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const cap = Math.round(baseH * 0.8);
  return n > cap ? 0 : n;
}

function recompute(patch: { inset?: number; rn?: number; anim?: number }) {
  const inset = sane(patch.inset ?? state.inset);
  const rn = sane(patch.rn ?? state.rn);
  const anim = sane(patch.anim ?? state.anim);
  // نسخة اختبار فقط: بتحاكي جهاز مش بيوصّل أي قياس كيبورد (زي جهاز المستخدم)
  const forced = process.env.EXPO_PUBLIC_KB_FORCE_ZERO === "1";
  const real = forced ? 0 : Math.max(inset, rn, anim);
  const fallback = real > 0 ? 0 : state.fallback;
  const raw = Math.max(real, fallback);
  const lift = Math.max(0, raw - winShrink);
  commit({ inset, rn, anim, raw, shrink: winShrink, lift, winH: baseH, fallback });
}

/** بيتحمّل مرة واحدة في جذر التطبيق. بيجمع القياس من ٣ مصادر وبيوزّعه على كل الشاشات. */
/**
 * وضع الوسادة الأصلية: الموديول الـnative بيقصّر جذر RN بنفسه بمقدار الكيبورد،
 * فمفيش أي حساب في JS. ده الوضع الافتراضي على أندرويد لأنه بيعتمد على الـime insets
 * الحقيقية بس — مش على أرقام Dimensions اللي بتختلف من روم لروم (أندرويد ١٦+).
 * نقدر نقفله بـ EXPO_PUBLIC_KB_NATIVE_PAD=0 لو احتجنا نقارن.
 */
const NATIVE_PAD =
  Platform.OS === "android" && Number(Platform.Version) >= 35 && process.env.EXPO_PUBLIC_KB_NATIVE_PAD === "1";

export function KeyboardHeightListener() {
  // ١) الأساس: WindowInsets.Type.ime من الموديول الـnative (dp حقيقي)
  const [insetH, setInsetH] = useState(getKeyboardInset);
  useEffect(() => {
    setInsetH(getKeyboardInset());
    const off = subscribeKeyboardInset((h) => setInsetH(h));
    // الموديول بيربط الـprobe على الـactivity لما تكون جاهزة، فبنعيد القراءة كل شوية
    const t = setInterval(() => setInsetH(getKeyboardInset()), 700);
    return () => { off(); clearInterval(t); };
  }, []);

  // ٢) احتياطي: أحداث Keyboard بتاعة react-native (dp)
  const [rnH, setRnH] = useState(0);
  useEffect(() => {
    if (Platform.OS === "web") return undefined;
    const show = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hide = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const onShow = Keyboard.addListener(show, (e) => setRnH(Math.round(e.endCoordinates?.height ?? 0)));
    const onHide = Keyboard.addListener(hide, () => setRnH(0));
    // مهم: Keyboard.metrics لازم تتنادى كـmethod على الكائن نفسه. لو أخدناها في متغير
    // وناديناها لوحدها، `this` بيبقى undefined وKeyboard بيرمي TypeError
    // (_currentlyShowing of undefined) — فالاحتياطي ده كان بيبقى صفر على أي جهاز
    // أحداث الكيبورد مش بتيجي عليه (أندرويد 15+ edge-to-edge).
    const poll = setInterval(() => {
      let h = 0;
      let visible = false;
      try {
        const kb = Keyboard as unknown as { metrics?: () => { height?: number } | undefined; isVisible?: () => boolean };
        h = Math.round(kb.metrics?.()?.height ?? 0);
        visible = typeof kb.isVisible === "function" ? kb.isVisible() === true : h > 0;
      } catch {
        h = 0;
      }
      // لو مفيش قياس بس الكيبورد ظاهر، بنسيب آخر قيمة معروفة بدل ما نصفّرها
      setRnH((prev) => (h > 0 ? h : visible ? prev : 0));
    }, 400);
    return () => {
      onShow.remove();
      onHide.remove();
      clearInterval(poll);
    };
  }, []);

  // ٣) احتياطي تاني: reanimated (بيقرا insets بنفسه). قيمته بتتشيّك في sane() لو طلعت بيكسلات.
  const anim = useAnimatedKeyboard({ isStatusBarTranslucentAndroid: true, isNavigationBarTranslucentAndroid: true });
  const [animH, setAnimH] = useState(0);
  useAnimatedReaction(
    () => Math.round(anim.height.value ?? 0),
    (h, prev) => {
      if (h !== prev) runOnJS(setAnimH)(h);
    },
    [],
  );

  useEffect(() => {
    recompute({ inset: insetH, rn: rnH, anim: animH });
  }, [insetH, rnH, animH]);

  useEffect(() => {
    if (!NATIVE_PAD) return;
    setNativeKeyboardPad(true);
  }, []);

  useEffect(() => () => { dimSub.remove(); }, []);

  return null;
}

/** الرفع الحالي لأي مكوّن في أي شاشة (بيتحدّث لوحده). */
export function useKeyboardHeight(): number {
  return useSyncExternalStore(subscribe, () => (NATIVE_PAD ? 0 : state.lift), () => (NATIVE_PAD ? 0 : state.lift));
}

/** القياس كامل — للتشخيص بس. */
export function useKeyboardState(): KeyboardState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * يبعت أرقام الكيبورد الحالية للسيرفر فورًا (من غير تهدئة) — بننده عليه أول ما
 * شاشة الكتابة تفتح وأول ما الكيبورد يظهر، عشان أي عطل على جهاز مستخدم يبان بالأرقام.
 * tag: open / shown / closed
 */
/** وضع رفع الشريط فوق الكيبورد، مشترك بين شاشة المحادثة وشريط رد الستوري. */
export type KbLiftMode = "js" | "native" | "sticky";
let liftMode: KbLiftMode = "sticky";
let liftModeVersion = 0;
export function getKbLiftMode() { return liftMode; }
export function setKbLiftMode(m: KbLiftMode) {
  liftMode = m;
  liftModeVersion += 1;
  listeners.forEach((fn) => fn());
}
export function useKbLiftMode(): KbLiftMode {
  useSyncExternalStore(subscribe, () => liftModeVersion, () => liftModeVersion);
  return liftMode;
}

/** أرقام حاسمة للتشخيص: موضع الشريط على الشاشة وحد الكيبورد — بيتحطوا من شاشة المحادثة. */
export const kbMetrics: { composerY: number; composerBottom: number; keyboardTop: number; mode: string } = { composerY: -1, composerBottom: -1, keyboardTop: -1, mode: "js" };
let kbMetricsVersion = 0;
export function setKbMetrics(m: Partial<typeof kbMetrics>) {
  Object.assign(kbMetrics, m);
  kbMetricsVersion += 1;
  listeners.forEach((fn) => fn());
}
/** الشارة لازم تتفاعل مع تغيّر الأرقام — من غير نسخة العداد دي بتفضل على قيم أول رسمة. */
export function useKbMetrics() {
  return useSyncExternalStore(subscribe, () => kbMetricsVersion, () => kbMetricsVersion);
}

export function reportKeyboardSnapshot(tag: string) {
  // الكيبورد اتفتح والقياس كله صفر: الجهاز مش بيوصّل الـinsets (بيحصل على بعض أجهزة
  // أندرويد ١٥+ edge-to-edge). بنرفع بالقياس الحقيقي المحفوظ من نفس الجهاز، ولو مفيش
  // بنرفع بنسبة من الشاشة — الرفع الغلط أهون بكتير من خانة كتابة مستخبية ورا الكيبورد.
  if (tag === "zero-while-typing" && state.raw === 0) {
    const fb = lastGoodKb > 0 ? lastGoodKb : defaultKb();
    state = { ...state, fallback: fb, raw: fb, lift: Math.max(0, fb - winShrink) };
    console.log(`[wanas.kb] fallback lift=${state.lift} (lastGood=${lastGoodKb})`);
    listeners.forEach((fn) => fn());
  } else if (tag === "open" || tag === "closed") {
    if (state.fallback !== 0) {
      state = { ...state, fallback: 0 };
      recompute({});
    }
  }
  const s = state;
  const dim = Dimensions.get("window");
  const line = `ime=${s.raw} rn=${s.rn} anim=${s.anim} inset=${s.inset} shrink=${s.shrink} lift=${s.lift} win=${s.winH} dim=${Math.round(dim.height)}x${Math.round(dim.width)}`;
  console.log(`[wanas.kb] report=${tag} ${line}`);
  void reportCrash({
    phase: "launch",
    message: `kb:${tag} ${line}`,
  }).catch(() => undefined);
}

/**
 * الرفع الجاهز لأي شريط كتابة.
 * بيرجع { lift, kb, onLayout }: حط onLayout على الحاوية اللي flex:1 في الشاشة،
 * وارفع الشريط بـ lift (marginBottom أو paddingBottom أو spacer).
 * لو الحاوية نفسها اتصغّرت، بنخصم الأكبر، فمفيش رفع مزدوج في أي حالة.
 */
let armTimer: ReturnType<typeof setTimeout> | null = null;

/** Call on TextInput focus: if every source is still 0 after 900ms, lift with the saved/default height. */
export function armKeyboardFallback() {
  if (armTimer) clearTimeout(armTimer);
  armTimer = setTimeout(() => { if (state.raw === 0) reportKeyboardSnapshot("zero-while-typing"); }, 900);
}

export function useKeyboardLift() {
  const s = useKeyboardState();
  const [h, setH] = useState(0);
  const h0 = useRef(0);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const height = Math.round(e.nativeEvent.layout.height);
    setH(height);
    if (s.raw === 0 && height > 0) h0.current = height;
  }, [s.raw]);
  const boxShrink = s.raw > 0 && h0.current > 0 && h > 0 ? Math.max(0, h0.current - h) : 0;
  // الحاوية نفسها هي الدليل: لو ارتفاعها مااتغيرش، الليوت ماعملش resize حتى لو النظام
  // قال إن الويندو اتصغرت (بيحصل على رومات زي هواوي مع edge-to-edge) — وقتها الرفع = ارتفاع الكيبورد.
  const shrink = h0.current > 0 && h > 0 ? boxShrink : Math.max(s.shrink, boxShrink);
  const lift = NATIVE_PAD ? 0 : s.raw > 0 ? Math.max(0, s.raw - shrink) : 0;
  return { lift, kb: s.raw, onLayout };
}
