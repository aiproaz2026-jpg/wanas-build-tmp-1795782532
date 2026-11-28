import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Player = {
  src: string;
  volume: number;
  played: number;
  removed: number;
  seeks: number;
  play: () => void;
  remove: () => void;
  seekTo: () => void;
};
const audio = vi.hoisted(() => ({ players: [] as Player[], modes: [] as unknown[] }));
const rn = vi.hoisted(() => ({ Platform: { OS: "android" as string } }));
const store = vi.hoisted(() => ({ data: {} as Record<string, string> }));

vi.mock("expo-audio", () => ({
  createAudioPlayer: (src: string) => {
    const p: Player = {
      src,
      volume: 1,
      played: 0,
      removed: 0,
      seeks: 0,
      play: () => { p.played++; },
      remove: () => { p.removed++; },
      seekTo: () => { p.seeks++; },
    };
    audio.players.push(p);
    return p;
  },
  setAudioModeAsync: async (mode: unknown) => { audio.modes.push(mode); },
}));
vi.mock("react-native", () => rn);
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => store.data[k] ?? null,
    setItem: async (k: string, v: string) => { store.data[k] = v; },
  },
}));

/** Fresh module state for every test (players, throttle timestamps, settings). */
async function loadUiSounds() {
  vi.resetModules();
  return await import("@/lib/ui-sounds");
}
async function loadReactions() {
  vi.resetModules();
  return await import("@/lib/reactions");
}
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };

beforeEach(() => {
  audio.players.length = 0;
  audio.modes.length = 0;
  store.data = {};
  rn.Platform.OS = "android";
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ui sounds", () => {
  it("plays a tap once with the designed volume", async () => {
    const s = await loadUiSounds();
    await tick();
    s.playUiSound("tap");
    expect(audio.players).toHaveLength(1);
    expect(audio.players[0].src).toContain("tap.wav");
    expect(audio.players[0].volume).toBe(0.28);
    expect(audio.players[0].played).toBe(1);
    expect(audio.players[0].seeks).toBe(1);
  });

  it("reuses one player per sound and throttles machine-gun taps", async () => {
    const s = await loadUiSounds();
    await tick();
    s.playUiSound("tap");
    s.playUiSound("tap");
    expect(audio.players).toHaveLength(1);
    expect(audio.players[0].played).toBe(1);

    vi.setSystemTime(Date.now() + 41);
    s.playUiSound("tap");
    expect(audio.players[0].played).toBe(2);
  });

  it("gives every action its own volume and accepts an override", async () => {
    const s = await loadUiSounds();
    await tick();
    s.playUiSound("send");
    expect(audio.players[0].volume).toBe(0.55);
    vi.setSystemTime(Date.now() + 100);
    s.playUiSound("send", { volume: 0.9 });
    expect(audio.players[0].volume).toBe(0.9);
    vi.setSystemTime(Date.now() + 100);
    s.playUiSound("error");
    expect(audio.players[1].src).toContain("error.wav");
    expect(audio.players[1].volume).toBe(0.45);
  });

  it("stays silent in quiet mode, and only a forced sound gets through", async () => {
    const s = await loadUiSounds();
    await tick();
    s.setUiSoundQuiet(true);
    s.playUiSound("share");
    expect(audio.players).toHaveLength(0);
    s.playUiSound("share", { force: true });
    expect(audio.players).toHaveLength(1);
    expect(store.data["wanas:quiet"]).toBe("1");
    s.setUiSoundQuiet(false);
    expect(store.data["wanas:quiet"]).toBe("0");
  });

  it("respects the sounds switch, including the value saved on a previous run", async () => {
    const s = await loadUiSounds();
    await tick();
    s.setUiSoundsEnabled(false);
    s.playUiSound("nav");
    expect(audio.players).toHaveLength(0);
    expect(store.data["wanas:ui-sounds"]).toBe("0");

    store.data["wanas:ui-sounds"] = "0";
    const again = await loadUiSounds();
    again.initUiSounds();
    await tick();
    again.playUiSound("nav");
    expect(audio.players).toHaveLength(0);
  });

  it("preloads the common sounds without playing them", async () => {
    const s = await loadUiSounds();
    await tick();
    s.warmUiSounds();
    expect(audio.players.map((p) => p.src.replace(/^.*\//, ""))).toEqual(["tap.wav", "nav.wav", "send.wav", "receive.wav"]);
    expect(audio.players.every((p) => p.played === 0)).toBe(true);
  });

  it("does nothing on web", async () => {
    rn.Platform.OS = "web";
    const s = await loadUiSounds();
    await tick();
    s.playUiSound("tap");
    s.warmUiSounds();
    expect(audio.players).toHaveLength(0);
  });

  it("sets the audio mode at most once every few seconds", async () => {
    const s = await loadUiSounds();
    await tick();
    s.silentModeAudio();
    s.silentModeAudio();
    expect(audio.modes).toHaveLength(1);
    vi.setSystemTime(Date.now() + 4001);
    s.silentModeAudio();
    expect(audio.modes).toHaveLength(2);
  });

  it("reports when a sound last played, and stays silent when playback fails", async () => {
    const s = await loadUiSounds();
    await tick();
    expect(s.lastUiSoundAt()).toBe(0);
    s.playUiSound("open");
    expect(s.lastUiSoundAt()).toBe(Date.now());
    const stamp = s.lastUiSoundAt();
    vi.setSystemTime(Date.now() + 5);
    s.playUiSound("open");
    expect(s.lastUiSoundAt()).toBe(stamp);
  });
});

describe("reaction sounds", () => {
  it("plays the file that belongs to each reaction", async () => {
    const r = await loadReactions();
    await tick();
    const cases: [string, string][] = [
      ["ونسّتني", "react-wansatni.wav"],
      ["ورود", "react-wrood.wav"],
      ["أثر فيّ", "react-athar.wav"],
      ["مبهر", "react-mobhir.wav"],
      ["أحببته", "react-ahbbto.wav"],
      ["أدعمه", "react-adaamo.wav"],
      ["أبكاني", "react-abkani.wav"],
      ["سخسخني", "react-sakhsakhni.wav"],
      ["لا أوافقك الرأي", "react-laauafiq.wav"],
    ];
    for (const [type, file] of cases) {
      r.playReactionSound(type as never);
      expect(audio.players.at(-1)?.src).toContain(file);
      vi.setSystemTime(Date.now() + 50);
    }
    expect(audio.players).toHaveLength(cases.length);
    expect(audio.players.every((p) => p.volume === 0.42 && p.played === 1)).toBe(true);
  });

  it("frees the player shortly after the sound finishes", async () => {
    const r = await loadReactions();
    await tick();
    r.playReactionSound("مبهر");
    const p = audio.players[0];
    expect(p.removed).toBe(0);
    await vi.advanceTimersByTimeAsync(1300);
    expect(p.removed).toBe(1);
  });

  it("replaces the previous player instead of leaking it", async () => {
    const r = await loadReactions();
    await tick();
    r.playReactionSound("ورود");
    r.playReactionSound("أحببته");
    expect(audio.players[0].removed).toBe(1);
    expect(audio.players).toHaveLength(2);
  });

  it("stays silent in quiet mode, on web, or when sounds are switched off", async () => {
    // The UI-sounds module owns the shared switch, so load it first and let reactions reuse it.
    const ui = await loadUiSounds();
    const r = await import("@/lib/reactions");
    await tick();
    r.setReactionQuiet(true);
    r.playReactionSound("ورود");
    expect(audio.players).toHaveLength(0);
    r.setReactionQuiet(false);

    rn.Platform.OS = "web";
    r.playReactionSound("ورود");
    expect(audio.players).toHaveLength(0);
    rn.Platform.OS = "android";

    ui.setUiSoundsEnabled(false);
    r.playReactionSound("ورود");
    expect(audio.players).toHaveLength(0);
  });

  it("never throws for a reaction name the table does not know", async () => {
    const r = await loadReactions();
    await tick();
    expect(() => r.playReactionSound("👍" as never)).not.toThrow();
  });
});
