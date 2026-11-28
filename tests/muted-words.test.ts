import { beforeEach, describe, expect, it, vi } from "vitest";

const secure = vi.hoisted(() => ({ data: {} as Record<string, string> }));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => secure.data[k] ?? null,
  setItemAsync: async (k: string, v: string) => { secure.data[k] = v; },
}));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: async () => null, setItem: async () => {} } }));

async function fresh() {
  vi.resetModules();
  return await import("@/lib/muted-words");
}

beforeEach(() => {
  secure.data = {};
});

describe("muted words filter", () => {
  it("hides posts that contain a muted word, whatever the case", async () => {
    const m = await fresh<typeof import("@/lib/muted-words")>("@/lib/muted-words");
    expect(m.hasMutedWord("Hello world", ["HELLO"])).toBe(true);
    expect(m.hasMutedWord("hello world", ["hello"])).toBe(true);
    expect(m.hasMutedWord("كلام عن السياسة", ["السياسة"])).toBe(true);
    expect(m.hasMutedWord("كلام عادي", ["السياسة"])).toBe(false);
  });

  it("never hides everything for empty input", async () => {
    const m = await fresh<typeof import("@/lib/muted-words")>("@/lib/muted-words");
    expect(m.hasMutedWord("", ["x"])).toBe(false);
    expect(m.hasMutedWord(null, ["x"])).toBe(false);
    expect(m.hasMutedWord(undefined, ["x"])).toBe(false);
    expect(m.hasMutedWord("text", [])).toBe(false);
    expect(m.hasMutedWord("text", [""])).toBe(false);
  });

  it("normalises the saved list and drops duplicates and blanks", async () => {
    const m = await fresh<typeof import("@/lib/muted-words")>("@/lib/muted-words");
    expect(await m.saveMutedWords(["  FOO ", "foo", "", "Bar"])).toEqual(["foo", "bar"]);
    expect(await m.loadMutedWords()).toEqual(["foo", "bar"]);
    expect(secure.data["wanas-muted-words-v1"]).toBe(JSON.stringify(["foo", "bar"]));
  });

  it("matches words stored by an older build that kept their case", async () => {
    secure.data["wanas-muted-words-v1"] = JSON.stringify(["SPOILER"]);
    const m = await fresh<typeof import("@/lib/muted-words")>("@/lib/muted-words");
    expect(await m.loadMutedWords()).toEqual(["SPOILER"]);
    expect(m.hasMutedWord("no spoilers here", await m.loadMutedWords())).toBe(true);
  });
});

