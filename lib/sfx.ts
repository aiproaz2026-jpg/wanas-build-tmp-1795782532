/**
 * lib/sfx.ts — WANAS sound effects (original, synthesised set)
 *
 * أصوات ونس: ١٣ صوت قصير مولّدين من scripts-sfx/gen_sfx.py — تكة لكل زرار، ونغمة لكل
 * تفاعل من التسعة، ومشاركة، ونشر، وخلص التحديث. كلهم ملفات WAV صغيرة في assets/sfx.
 *
 * What it is
 * ----------
 * One tiny, dependency-free player for short UI sounds built on expo-audio (already in
 * package.json). Players are created lazily the first time a sound is needed and reused
 * afterwards, so importing this file costs nothing at boot.
 *
 * Quick start
 * -----------
 *   import { initSfx, playSfx, playReactionSfx, setSfxEnabled, isSfxEnabled } from "@/lib/sfx";
 *
 *   initSfx();                       // once, at app boot (loads the saved on/off pref)
 *   playSfx("tab");                  // every button press
 *   playSfx("publish");              // post / story sent
 *   playSfx("share");                // share sheet sent
 *   playSfx("done");                 // pull-to-refresh finished
 *   playReactionSfx(reaction.type);  // any of the 9 reactions
 *
 *   setSfxEnabled(false);            // settings switch; persisted under "wanas-sfx"
 *   isSfxEnabled();                  // current value (reads storage on first call)
 *   preloadSfx();                    // optional warm-up, see below
 *
 * API
 * ---
 *   SFX_NAMES: readonly SfxName[]           every playable name, for settings screens
 *   REACTION_SFX: Record<ReactionType, SfxName>  reaction id -> sound name (stable mapping)
 *   initSfx(): void                         read the saved pref once; safe to call twice
 *   isSfxEnabled(): boolean                 false only when the user switched sounds off
 *   setSfxEnabled(on): void                 persist the switch (key "wanas-sfx")
 *   setSfxQuiet(on): void                   in-memory mute for the app's quiet mode (not saved)
 *   preloadSfx(names?): void                create players ahead of time; defaults to ["tab"]
 *   playSfx(name, opts?): void              fire and forget; never throws
 *   playReactionSfx(type, opts?): void      same, keyed by reaction id
 *   releaseSfx(): void                      free every player (call on sign-out if you like)
 *
 * Behaviour worth knowing
 * -----------------------
 * * Silent mode is respected: the audio session is set with playsInSilentMode:false, so the
 *   iOS mute switch and Android silent/vibrate mode silence these sounds. The session is
 *   only touched right before a sound plays, so it cannot fight the video/voice players at
 *   boot (that was a real crash source before).
 * * Web is a no-op (expo-audio has no UI-sound path there), and every failure is swallowed:
 *   a missing sound must never break a button.
 * * Rate limited per sound (~45 ms) and globally (~25 ms) so a fast scroll cannot machine-gun
 *   the same tick.
 * * `preloadSfx()` is deliberately lazy: call it after the first screen is interactive. It
 *   defaults to the tap sound only, because creating a dozen native players at boot is not
 *   worth it and has caused trouble on low-end Android before.
 * * Independent of lib/ui-sounds.ts and lib/reactions.ts (same idea, different asset set).
 *   The lead picks which module the app wires; this one only knows assets/sfx/*.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { Platform } from "react-native";
import { initRinger, uiSoundAllowed } from "@/lib/ringer";
import type { ReactionType } from "@/constants/wanas";

export type SfxName = "tab" | "publish" | "share" | "done" | ReactionType;

/** Every playable sound. Reaction ids are the Arabic ids from constants/wanas.ts. */
export const SFX_NAMES: readonly SfxName[] = [
  "tab",
  "publish",
  "share",
  "done",
  "ونسّتني",
  "ورود",
  "أثر فيّ",
  "مبهر",
  "أحببته",
  "أدعمه",
  "أبكاني",
  "سخسخني",
  "لا أوافقك الرأي",
] as const;

/** reaction id -> sound name. Identity today, but keeps call sites readable and swappable. */
export const REACTION_SFX: Record<ReactionType, SfxName> = {
  "ونسّتني": "ونسّتني",
  "ورود": "ورود",
  "أثر فيّ": "أثر فيّ",
  "مبهر": "مبهر",
  "أحببته": "أحببته",
  "أدعمه": "أدعمه",
  "أبكاني": "أبكاني",
  "سخسخني": "سخسخني",
  "لا أوافقك الرأي": "لا أوافقك الرأي",
};

const SOURCES: Record<SfxName, number> = {
  tab: require("../assets/sfx/tab.wav"),
  publish: require("../assets/sfx/publish.wav"),
  share: require("../assets/sfx/share.wav"),
  done: require("../assets/sfx/done.wav"),
  "ونسّتني": require("../assets/sfx/react-wansatni.wav"),
  "ورود": require("../assets/sfx/react-wrood.wav"),
  "أثر فيّ": require("../assets/sfx/react-athar.wav"),
  "مبهر": require("../assets/sfx/react-mobhir.wav"),
  "أحببته": require("../assets/sfx/react-ahbbto.wav"),
  "أدعمه": require("../assets/sfx/react-adaamo.wav"),
  "أبكاني": require("../assets/sfx/react-abkani.wav"),
  "سخسخني": require("../assets/sfx/react-sakhsakhni.wav"),
  "لا أوافقك الرأي": require("../assets/sfx/react-laauafiq.wav"),
};

/** Mix level per sound. Taps stay quiet; the "something happened" sounds sit a bit higher. */
const VOLUME: Record<SfxName, number> = {
  tab: 0.30,
  publish: 0.55,
  share: 0.50,
  done: 0.45,
  "ونسّتني": 0.45,
  "ورود": 0.45,
  "أثر فيّ": 0.40,
  "مبهر": 0.48,
  "أحببته": 0.48,
  "أدعمه": 0.42,
  "أبكاني": 0.40,
  "سخسخني": 0.45,
  "لا أوافقك الرأي": 0.40,
};

const STORAGE_KEY = "wanas-sfx";

let enabled = true;
let prefLoaded = false;
let quiet = false;
let sessionAt = 0;
let lastAnyAt = 0;

const players = new Map<SfxName, AudioPlayer>();
const lastAt = new Map<SfxName, number>();

function readPref() {
  if (prefLoaded) return;
  prefLoaded = true;
  void AsyncStorage.getItem(STORAGE_KEY)
    .then((v) => {
      // only an explicit "0" turns sounds off; a missing key keeps the default (on)
      if (v === "0") enabled = false;
    })
    .catch(() => undefined);
}

/** Read the saved preference once. Call at app boot; safe to call repeatedly. */
export function initSfx() {
  readPref();
  initRinger();
}

/** False only when the user switched sounds off in settings. */
export function isSfxEnabled() {
  readPref();
  return enabled;
}

/** Settings switch. Persisted under "wanas-sfx" ("1" on, "0" off). */
export function setSfxEnabled(on: boolean) {
  enabled = on;
  prefLoaded = true;
  void AsyncStorage.setItem(STORAGE_KEY, on ? "1" : "0").catch(() => undefined);
}

/**
 * In-memory mute, for wiring the app's existing "وضع الهدوء" switch. Not persisted:
 * the switch that owns that preference saves it itself.
 */
export function setSfxQuiet(on: boolean) {
  quiet = on;
}

/**
 * Set the audio session so UI sounds follow the device silent switch. Throttled: video and
 * voice players change the same session, so resetting it before every tick is wasted work.
 */
function silentAwareSession() {
  const now = Date.now();
  if (now - sessionAt < 4000) return;
  sessionAt = now;
  void setAudioModeAsync({ playsInSilentMode: false, shouldPlayInBackground: false }).catch(() => undefined);
}

function player(name: SfxName): AudioPlayer | null {
  const existing = players.get(name);
  if (existing) return existing;
  try {
    const created = createAudioPlayer(SOURCES[name]);
    players.set(name, created);
    return created;
  } catch {
    return null;
  }
}

/**
 * Create players ahead of time so the first real tap is instant. Lazy on purpose: call it
 * once the first screen is up, not during boot. Defaults to the tap sound only.
 */
export function preloadSfx(names: readonly SfxName[] = ["tab"]) {
  if (Platform.OS === "web") return;
  readPref();
  for (const name of names) player(name);
}

/**
 * Play a sound. Fire-and-forget: returns nothing, never throws, does nothing when sounds are
 * off, muted, on web, or when the same sound played a moment ago.
 */
export function playSfx(name: SfxName, options?: { force?: boolean; volume?: number }) {
  readPref();
  if (Platform.OS === "web") return;
  if (!uiSoundAllowed()) return; // موبايل صامت/اهتزاز: مفيش صوت واجهة خالص
  if (!options?.force && (!enabled || quiet)) return;

  const now = Date.now();
  if (now - (lastAt.get(name) ?? 0) < 45) return;
  if (now - lastAnyAt < 25) return;
  lastAt.set(name, now);
  lastAnyAt = now;

  silentAwareSession();
  const p = player(name);
  if (!p) return;
  try {
    p.volume = options?.volume ?? VOLUME[name];
    // restart from the top so a repeated tap is a fresh tick, not silence
    void p.seekTo(0).catch(() => undefined);
    p.play();
  } catch {
    /* a sound is never worth an error */
  }
}

/** Play the sound that belongs to a reaction id. */
export function playReactionSfx(type: ReactionType, options?: { force?: boolean; volume?: number }) {
  playSfx(REACTION_SFX[type], options);
}

/** Free every native player. Optional; useful on sign-out or in a memory-pressure handler. */
export function releaseSfx() {
  for (const p of players.values()) {
    try {
      p.remove();
    } catch {
      /* already released */
    }
  }
  players.clear();
  lastAt.clear();
  lastAnyAt = 0;
}
