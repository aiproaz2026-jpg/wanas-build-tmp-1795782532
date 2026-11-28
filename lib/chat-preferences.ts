import { pushUserState, pullUserState } from "@/lib/user-state";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { DeviceEventEmitter, Platform } from "react-native";

export type ConversationPreference = {
  pinned?: boolean;
  archived?: boolean;
  locked?: boolean;
  muted?: boolean;
  hideActivity?: boolean;
  hideTyping?: boolean;
  readReceipts?: boolean;
  /** حفظ الصور الواردة تلقائيًا في معرض الهاتف */
  autoSaveMedia?: boolean;
  /** لقب أنت اللي حطّيته للطرف الآخر (يظهر عندك بس). */
  nickname?: string;
  /** لون الونسة (hex) — تلوين خفيف لخلفية المحادثة. */
  tint?: string;
  /** وقت انتهاء الكتم المؤقت (ms). */
  muteUntil?: number;
  /** نغمة رنين خاصة بالشخص ده (مفتاح من RINGTONES). */
  ringtone?: string;
  /** تقييد: كلامه بيوصلك بدون ما يشوف نشاطك أو الكتابة أو القراءة. */
  restricted?: boolean;
};

// نغمات الرنين المتاحة (ملفات مجانية جوه التطبيق)
export const RINGTONES: { key: string; label: string; src: number }[] = [
  { key: "ring", label: "نغمة ونس", src: require("../assets/sounds/ring.wav") },
  { key: "abkani", label: "أبكاني", src: require("../assets/sounds/abkani.wav") },
  { key: "adaamo", label: "أضعامو", src: require("../assets/sounds/adaamo.wav") },
  { key: "mobhir", label: "مبهر", src: require("../assets/sounds/mobhir.wav") },
  { key: "wrood", label: "ورود", src: require("../assets/sounds/wrood.wav") },
  { key: "wansatni", label: "ونستني", src: require("../assets/sounds/wansatni.wav") },
];

export type MessageGlobalPreferences = {
  hideActivity: boolean;
  hideTyping: boolean;
  readReceipts: boolean;
  notifications: boolean;
  sounds: boolean;
  appLock: boolean;
};

export type ScheduledMessage = {
  localId: string;
  recipientId: string;
  body: string;
  mediaType: string | null;
  mediaUrl: string | null;
  scheduledAt: string;
  disappearAfter: string | null;
};

export type MessageLocalState = {
  conversations: Record<string, ConversationPreference>;
  global: MessageGlobalPreferences;
  hiddenMessageIds: string[];
  savedMessageIds: string[];
  scheduledMessages: ScheduledMessage[];
};

const DEFAULTS: MessageLocalState = {
  conversations: {},
  global: {
    hideActivity: false,
    hideTyping: false,
    readReceipts: true,
    notifications: true,
    sounds: true,
    appLock: false,
  },
  hiddenMessageIds: [],
  savedMessageIds: [],
  scheduledMessages: [],
};

function storageKey(userId: string) {
  return `wanas-messaging-v1:${userId}`;
}

function scheduleKey(userId: string) {
  return `wanas-messaging-scheduled-v1:${userId}`;
}

const queues = new Map<string, Promise<unknown>>();

function freshDefaults(): MessageLocalState {
  return {
    ...DEFAULTS,
    conversations: {},
    global: { ...DEFAULTS.global },
    hiddenMessageIds: [],
    savedMessageIds: [],
    scheduledMessages: [],
  };
}

export async function loadMessageState(userId: string): Promise<MessageLocalState> {
  try {
    const [raw, scheduleRaw] = await Promise.all([
      AsyncStorage.getItem(storageKey(userId)).catch(() => null).then((v) => v ?? (globalThis as { __wanasMsgMem?: Record<string, string> }).__wanasMsgMem?.[storageKey(userId)] ?? (Platform.OS === "web" && typeof localStorage !== "undefined" ? localStorage.getItem(storageKey(userId)) : null)),
      Platform.OS === "web" ? Promise.resolve(null) : SecureStore.getItemAsync(scheduleKey(userId)).catch(() => null),
    ]);
    if (!raw) {
      const remote = await pullUserState<{ conversations?: MessageLocalState["conversations"] }>("chat_conversations");
      return { ...freshDefaults(), conversations: remote?.conversations ?? {} };
    }
    const parsed = JSON.parse(raw) as Partial<MessageLocalState>;
    let securedSchedules: ScheduledMessage[] | null = null;
    if (scheduleRaw) {
      try { securedSchedules = JSON.parse(scheduleRaw) as ScheduledMessage[]; } catch { securedSchedules = []; }
    }
    return {
      ...DEFAULTS,
      ...parsed,
      conversations: parsed.conversations ?? {},
      global: { ...DEFAULTS.global, ...(parsed.global ?? {}) },
      hiddenMessageIds: parsed.hiddenMessageIds ?? [],
      savedMessageIds: parsed.savedMessageIds ?? [],
      scheduledMessages: securedSchedules ?? parsed.scheduledMessages ?? [],
    };
  } catch {
    return freshDefaults();
  }
}

export async function updateMessageState(
  userId: string,
  update: (current: MessageLocalState) => MessageLocalState,
): Promise<MessageLocalState> {
  const key = storageKey(userId);
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.then(async () => {
    const current = await loadMessageState(userId);
    const value = update(current);
    const memory = (globalThis as { __wanasMsgMem?: Record<string, string> });
    memory.__wanasMsgMem = memory.__wanasMsgMem ?? {};
    const persist = async (k: string, v: string) => {
      memory.__wanasMsgMem![k] = v;
      try { await AsyncStorage.setItem(k, v); return; } catch { /* fall through */ }
      try { if (Platform.OS === "web" && typeof localStorage !== "undefined") localStorage.setItem(k, v); } catch { /* ignore: kept in memory */ }
    };
    if (Platform.OS === "web") {
      await persist(key, JSON.stringify(value));
    } else {
      const { scheduledMessages, ...plainState } = value;
      let secured = true;
      try { await SecureStore.setItemAsync(scheduleKey(userId), JSON.stringify(scheduledMessages)); } catch { secured = false; }
      await persist(key, JSON.stringify({ ...plainState, scheduledMessages: secured ? [] : scheduledMessages }));
    }
    void pushUserState("chat_conversations", { conversations: value.conversations });
    void pushUserState("chat_lock", { appLock: value.global.appLock }); // السيرفر يخفي نص الإشعارات لو القفل شغال
    DeviceEventEmitter.emit("wanas:messaging-state", { userId });
    return value;
  });
  queues.set(key, next);
  try {
    return await next;
  } finally {
    if (queues.get(key) === next) queues.delete(key);
  }
}

export function withConversation(
  state: MessageLocalState,
  peerId: string,
  patch: ConversationPreference,
): MessageLocalState {
  return {
    ...state,
    conversations: {
      ...state.conversations,
      [peerId]: { ...(state.conversations[peerId] ?? {}), ...patch },
    },
  };
}
