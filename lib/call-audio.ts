import { Platform } from "react-native";

/**
 * توجيه صوت المكالمة/الغرفة (أندرويد): وضع اتصال + سماعة خارجية بأعلى مستوى.
 * بيستخدم react-native-incall-manager. لو الموديول مش موجود (ويب/بناء قديم) كل الدوال بتبقى no-op.
 */
type IM = {
  start: (o?: { media?: "audio" | "video"; auto?: boolean; ringback?: string }) => void;
  stop: () => void;
  setForceSpeakerphoneOn: (v: boolean | null) => void;
  setSpeakerphoneOn: (v: boolean) => void;
  setKeepScreenOn: (v: boolean) => void;
};
let im: IM | null = null;
try {
  if (Platform.OS === "android") {
    const mod = require("react-native-incall-manager") as { default?: IM } & IM;
    im = mod.default ?? mod;
  }
} catch { im = null; }

export function callAudioAvailable() { return !!im; }

export function startCallAudio(video: boolean, speaker = true) {
  try {
    im?.start({ media: video ? "video" : "audio", auto: false });
    im?.setKeepScreenOn(video);
    setSpeaker(speaker);
  } catch { /* مفيش native: نكمل بصوت الـ WebView العادي */ }
}

export function setSpeaker(on: boolean) {
  try {
    im?.setSpeakerphoneOn(on);
    im?.setForceSpeakerphoneOn(on);
  } catch { /* ignore */ }
}

export function stopCallAudio() {
  try { im?.setForceSpeakerphoneOn(null); im?.stop(); } catch { /* ignore */ }
}
