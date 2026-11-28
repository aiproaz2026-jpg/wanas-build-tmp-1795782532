import { initRinger, uiSoundAllowed } from "@/lib/ringer";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * أصوات واجهة ونس — مؤثرات صوتية حقيقية من مكتبات مجانية مرخّصة للاستخدام التجاري
 * (Kenney CC0، أصوات أندرويد AOSP Apache-2.0، Mixkit Free License، OpenGameArt CC-BY،
 * Wikimedia Commons CC0). التفاصيل والمصادر والتراخيص لكل ملف: assets/sounds/LICENSES.md
 *
 * كل زرار في التطبيق بيدّي «تكة» قصيرة (tap)، والأفعال الكبيرة ليها صوتها الخاص:
 * إرسال رسالة، وصول رسالة، شير، تحديث، نجاح، خطأ، تنقّل، إشعار.
 *
 * الأصوات بتتحكم من إعدادات «الأصوات والاهتزاز»، وبتسكت مع وضع الهدوء.
 */

export type UiSoundName =
  | "tap"
  | "toggle"
  | "nav"
  | "back"
  | "send"
  | "receive"
  | "share"
  | "refresh"
  | "success"
  | "error"
  | "notify"
  | "like"
  | "record-start"
  | "record-stop"
  | "open"
  | "close"
  | "menu"
  | "done"
  | "publish";

const SOURCES: Record<UiSoundName, number> = {
  tap: require("../assets/sounds/ui/tap.wav"),
  toggle: require("../assets/sounds/ui/toggle.wav"),
  nav: require("../assets/sounds/ui/nav.wav"),
  back: require("../assets/sounds/ui/back.wav"),
  send: require("../assets/sounds/ui/send.wav"),
  receive: require("../assets/sounds/ui/receive.wav"),
  share: require("../assets/sounds/ui/share.wav"),
  refresh: require("../assets/sounds/ui/refresh.wav"),
  success: require("../assets/sounds/ui/success.wav"),
  error: require("../assets/sounds/ui/error.wav"),
  notify: require("../assets/sounds/ui/notify.wav"),
  like: require("../assets/sounds/ui/like.wav"),
  "record-start": require("../assets/sounds/ui/record-start.wav"),
  "record-stop": require("../assets/sounds/ui/record-stop.wav"),
  open: require("../assets/sounds/ui/open.wav"),
  close: require("../assets/sounds/ui/close.wav"),
  menu: require("../assets/sounds/ui/menu.wav"),
  done: require("../assets/sounds/ui/done.wav"),
  publish: require("../assets/sounds/ui/publish.wav"),
};

/** مستوى كل صوت: التكة اليومية هادية جدًا، والأفعال المهمة أعلى شوية. */
const VOLUME: Record<UiSoundName, number> = {
  tap: 0.28,
  toggle: 0.3,
  nav: 0.38,
  back: 0.34,
  send: 0.55,
  receive: 0.55,
  share: 0.5,
  refresh: 0.4,
  success: 0.5,
  error: 0.45,
  notify: 0.55,
  like: 0.45,
  "record-start": 0.4,
  "record-stop": 0.4,
  open: 0.35,
  close: 0.32,
  menu: 0.35,
  done: 0.4,
  publish: 0.5,
};

const STORAGE_KEY = "wanas:ui-sounds";
const QUIET_KEY = "wanas:quiet";

let enabled = true;
let quiet = false;
let settingsLoaded = false;

const players = new Map<UiSoundName, AudioPlayer>();
let lastAnyAt = 0;

/** آخر لحظة اتشغّل فيها أي صوت — بتستخدمها مكوّنات تانية عشان ما تكررش النغمة. */
export function lastUiSoundAt() {
  return lastAnyAt;
}
const lastAt = new Map<UiSoundName, number>();

function readSettings() {
  if (settingsLoaded) return;
  settingsLoaded = true;
  void AsyncStorage.getItem(STORAGE_KEY)
    .then((v) => {
      if (v === "0") enabled = false;
    })
    .catch(() => undefined);
  void AsyncStorage.getItem(QUIET_KEY)
    .then((v) => {
      quiet = v === "1";
    })
    .catch(() => undefined);
}

/** بتتنادى مرة عند إقلاع التطبيق. */
export function initUiSounds() {
  readSettings();
  initRinger();
}

export function isUiSoundsEnabled() {
  readSettings();
  return enabled;
}

export function setUiSoundsEnabled(on: boolean) {
  enabled = on;
  settingsLoaded = true;
  void AsyncStorage.setItem(STORAGE_KEY, on ? "1" : "0").catch(() => undefined);
}

/** وضع الهدوء مشترك مع أصوات التفاعلات. */
export function setUiSoundQuiet(on: boolean) {
  quiet = on;
  void AsyncStorage.setItem(QUIET_KEY, on ? "1" : "0").catch(() => undefined);
}

export function isUiSoundQuiet() {
  readSettings();
  return quiet;
}

let modeAt = 0;
/** UI sounds respect the device silent switch (iOS): video players may flip the mode, so reset it. */
export function silentModeAudio() {
  const now = Date.now();
  if (now - modeAt < 4000) return;
  modeAt = now;
  void setAudioModeAsync({ playsInSilentMode: false, shouldPlayInBackground: false }).catch(() => undefined);
}

function player(name: UiSoundName) {
  let p = players.get(name);
  if (!p) {
    p = createAudioPlayer(SOURCES[name]);
    players.set(name, p);
  }
  return p;
}

/**
 * بتشغّل صوت واجهة. الفشل صامت دايمًا: الصوت مش سبب يوقف أي حاجة.
 * `force` بتتخطى كتم وضع الهدوء (بتستخدم للإشعارات اللي المستخدم طالبها).
 */
export function playUiSound(name: UiSoundName, options?: { force?: boolean; volume?: number }) {
  readSettings();
  if (Platform.OS === "web") return;
  if (!uiSoundAllowed()) return; // موبايل صامت/اهتزاز: مفيش صوت واجهة خالص
  if (!options?.force && (!enabled || quiet)) return;

  const now = Date.now();
  const gap = name === "tap" || name === "toggle" ? 40 : 70;
  if (now - (lastAt.get(name) ?? 0) < gap) return;
  lastAt.set(name, now);
  lastAnyAt = now;

  silentModeAudio();
  try {
    const p = player(name);
    p.volume = options?.volume ?? VOLUME[name];
    try {
      p.seekTo(0);
    } catch {
      /* لو المشغّل لسه مش جاهز */
    }
    p.play();
  } catch {
    /* الصوت اختياري */
  }
}

/**
 * تحميل مسبق لأكتر الأصوات استخدامًا عشان أول ضغطة تبقى سريعة.
 *
 * مش بيتنادى وقت الإقلاع عن قصد: إنشاء مشغّلات صوت نيتف قبل ما التطبيق يستقر
 * كان من الأسباب المحتملة لقفل التطبيق بعد شاشة البداية، فالأصوات بقت تتكوّن
 * بشكل كسول أول ما تُستخدم.
 */
export function warmUiSounds() {
  if (Platform.OS === "web") return;
  readSettings();
  for (const name of ["tap", "nav", "send", "receive"] as UiSoundName[]) {
    try {
      player(name);
    } catch {
      /* ignore */
    }
  }
}
