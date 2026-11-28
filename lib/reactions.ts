import { uiSoundAllowed } from "@/lib/ringer";
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ReactionType } from "@/constants/wanas";
import { isUiSoundsEnabled, isUiSoundQuiet, silentModeAudio } from "@/lib/ui-sounds";

/** نغمة قصيرة لكل تفاعل (assets/sounds) — بتتشغل مرة عند الاختيار، والفشل صامت. */
const SOURCES: Record<ReactionType, number> = {
  "ونسّتني": require("../assets/sounds/ui/react-wansatni.wav"),
  "ورود": require("../assets/sounds/ui/react-wrood.wav"),
  "أثر فيّ": require("../assets/sounds/ui/react-athar.wav"),
  "مبهر": require("../assets/sounds/ui/react-mobhir.wav"),
  "أحببته": require("../assets/sounds/ui/react-ahbbto.wav"),
  "أدعمه": require("../assets/sounds/ui/react-adaamo.wav"),
  "أبكاني": require("../assets/sounds/ui/react-abkani.wav"),
  "سخسخني": require("../assets/sounds/ui/react-sakhsakhni.wav"),
  "لا أوافقك الرأي": require("../assets/sounds/ui/react-laauafiq.wav"),
};

let current: AudioPlayer | null = null;
let quiet = false;
void AsyncStorage.getItem("wanas:quiet").then((v) => { quiet = v === "1"; }).catch(() => undefined);
/** الوضع الهادئ: بيكتم صوت التفاعلات محليًا. */
export function setReactionQuiet(on: boolean) {
  quiet = on;
  void AsyncStorage.setItem("wanas:quiet", on ? "1" : "0").catch(() => undefined);
}

export function playReactionSound(type: ReactionType) {
  if (Platform.OS === "web" || quiet || !isUiSoundsEnabled() || isUiSoundQuiet() || !uiSoundAllowed()) return;
  silentModeAudio();
  try {
    current?.remove();
    const player = createAudioPlayer(SOURCES[type]);
    current = player;
    player.volume = 0.42;
    player.play();
    setTimeout(() => {
      try { player.remove(); } catch { /* already released */ }
      if (current === player) current = null;
    }, 1200);
  } catch {
    /* الصوت اختياري */
  }
}
