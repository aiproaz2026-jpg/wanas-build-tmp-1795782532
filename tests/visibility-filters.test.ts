import { beforeEach, describe, expect, it, vi } from "vitest";

const rn = vi.hoisted(() => ({
  Platform: { OS: "android" as string },
  Alert: { alert: () => {} },
  NativeModules: {},
  I18nManager: { allowRTL() {}, forceRTL() {}, isRTL: false },
  Modal: "Modal",
  View: "View",
  Text: "Text",
  FlatList: "FlatList",
  ActivityIndicator: "ActivityIndicator",
  StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 },
}));
const secure = vi.hoisted(() => ({ data: {} as Record<string, string> }));
const store = vi.hoisted(() => ({ data: {} as Record<string, string> }));

vi.mock("react-native", () => rn);
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => store.data[k] ?? null,
    setItem: async (k: string, v: string) => { store.data[k] = v; },
    removeItem: async (k: string) => { delete store.data[k]; },
  },
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => secure.data[k] ?? null,
  setItemAsync: async (k: string, v: string) => { secure.data[k] = v; },
}));
vi.mock("expo-audio", () => ({ createAudioPlayer: () => ({ play() {}, remove() {}, seekTo() {}, volume: 0 }), setAudioModeAsync: async () => {} }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getUser: async () => ({ data: { user: null } }) }, from: () => ({ insert: async () => ({}), update: () => ({ eq: async () => ({}) }) }) } }));
vi.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
vi.mock("@/components/sound-pressable", () => ({ Pressable: () => null }));
vi.mock("@/lib/user-state", () => ({ pullUserState: async () => null, pushUserState: async () => {} }));

async function fresh<T>(path: string): Promise<T> {
  vi.resetModules();
  return (await import(/* @vite-ignore */ path)) as T;
}

beforeEach(() => {
  secure.data = {};
  store.data = {};
  rn.Platform.OS = "android";
});

describe("chat access grant", () => {
  it("lets one chat open through, once", async () => {
    const a = await fresh<typeof import("@/lib/chat-access")>("@/lib/chat-access");
    expect(a.consumeChatAccess("peer-1")).toBe(false);
    a.grantChatAccess("peer-1");
    expect(a.consumeChatAccess("peer-1")).toBe(true);
    expect(a.consumeChatAccess("peer-1")).toBe(false);
    expect(a.consumeChatAccess("peer-2")).toBe(false);
  });
});

describe("disappearing post window", () => {
  it("returns no expiry for 'none' and the right offsets otherwise", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-28T08:00:00Z"));
    const { expiryToIso } = await import("@/components/audience-picker");
    expect(expiryToIso("none")).toBeNull();
    expect(expiryToIso("24h")).toBe("2026-11-29T08:00:00.000Z");
    expect(expiryToIso("7d")).toBe("2026-12-05T08:00:00.000Z");
    vi.useRealTimers();
  });
});
