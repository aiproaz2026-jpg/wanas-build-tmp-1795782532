import { setReactionQuiet } from "@/lib/reactions";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { router } from "expo-router";
import { sendCallSignal } from "@/lib/calls";
import { supabase } from "@/lib/supabase";
import { loadMessageState } from "@/lib/chat-preferences";
import { silenceReasonNow } from "@/lib/focus";
import { reportCrash } from "@/lib/crash-report";
import AsyncStorage from "@react-native-async-storage/async-storage";

const ONESIGNAL_APP_ID = "9dd7f98e-74c0-40a0-a4b5-9009574d0205"; // معرّف عام للتطبيق (مش سري)
const DEVICE_KEY = "wanas.push.device-id";

/** معرّف جهاز UUID ثابت: كل التوكنات بتاعة الجهاز ده تتسجل بيه عشان السيرفر يبعت إشعار واحد للجهاز. */
async function stableDeviceId(): Promise<string> {
  try {
    const cur = await AsyncStorage.getItem(DEVICE_KEY);
    if (cur && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cur)) return cur;
    const h = "0123456789abcdef"; let x = "";
    for (let i = 0; i < 32; i++) x += h[Math.floor(Math.random() * 16)];
    const id = `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-a${x.slice(17, 20)}-${x.slice(20, 32)}`;
    await AsyncStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch { return "00000000-0000-4000-a000-000000000000"; }
}

/** اشتراك OneSignal عن طريق REST بتوكن FCM الحالي (من غير SDK تقيل). بيرجّع subscription id. */
async function oneSignalSubscribe(fcm: string): Promise<string | null> {
  try {
    const cached = await AsyncStorage.getItem(`wanas.push.os.${fcm.slice(-24)}`);
    if (cached) return cached;
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 10000);
    const r = await fetch(`https://api.onesignal.com/apps/${ONESIGNAL_APP_ID}/users`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscriptions: [{ type: "AndroidPush", token: fcm, enabled: true }] }), signal: ctl.signal });
    clearTimeout(to);
    if (!r.ok) return null;
    const j = (await r.json()) as { subscriptions?: { id?: string }[] };
    const id = j.subscriptions?.[0]?.id ?? null;
    if (id) await AsyncStorage.setItem(`wanas.push.os.${fcm.slice(-24)}`, id);
    return id;
  } catch { return null; }
}

function pushLog(m: string) { void reportCrash({ message: `push: ${m}`, phase: "launch" }); }

let handlerInstalled = false;
let receivedListenerInstalled = false;
export let lastPushReceivedAt = 0;

/** لوج على الجهاز: كل إشعار وصل (في الواجهة) بيتسجل، عشان نعرف الجهاز عمل إيه بالإشعار. */
function installReceivedListener() {
  if (receivedListenerInstalled || Platform.OS === "web") return;
  receivedListenerInstalled = true;
  try {
    Notifications.addNotificationReceivedListener((n) => {
      lastPushReceivedAt = Date.now();
      const kind = (n.request.content.data as { kind?: string } | null)?.kind ?? "?";
      pushLog(`received kind=${kind}`);
    });
  } catch { /* best effort */ }
}

/** زرار «ابعتلي إشعار تجربة»: بيبعت إشعار حقيقي على كل أجهزتك ويرجّع حالة الصلاحيات والقناة. */
export async function sendTestPush(): Promise<{ queued: number; permission: string; error?: string }> {
  let permission = "unknown";
  try { permission = (await Notifications.getPermissionsAsync()).status; } catch { /* ignore */ }
  const before = lastPushReceivedAt;
  const { data, error } = await supabase.rpc("send_test_push");
  pushLog(`test requested permission=${permission} queued=${String(data)} err=${error?.message ?? "-"}`);
  if (error) return { queued: 0, permission, error: error.message };
  const queued = Number(data ?? 0);
  setTimeout(() => { pushLog(`test result receivedInApp=${lastPushReceivedAt > before}`); }, 90000);
  return { queued, permission };
}
let responseListenerInstalled = false;

/** Where a tapped notification should go. Only ai_done (or an explicit /ai-chat route) is handled here. */
export function routeForNotificationData(data: Record<string, unknown> | null | undefined): string | null {
  if (!data) return null;
  if (data.kind === "ai_done" || data.route === "/ai-chat") return "/ai-chat";
  return null;
}

async function openCallFromPush(notificationId: string) {
  try {
    const { data: me } = await supabase.auth.getUser();
    const { data: n } = await supabase.from("notifications").select("actor_id, payload, created_at").eq("id", notificationId).maybeSingle();
    const row = n as { actor_id?: string; payload?: { mode?: string }; created_at?: string } | null;
    if (!me.user || !row?.actor_id) return;
    if (Date.now() - new Date(row.created_at ?? 0).getTime() > 60000) { router.push("/notifications" as never); return; } // الرنّة قديمة: مكالمة فايتة
    const { data: p } = await supabase.from("profiles").select("display_name, username").eq("id", row.actor_id).maybeSingle();
    const prof = p as { display_name?: string; username?: string } | null;
    const mode = row.payload?.mode === "video" ? "video" : "audio";
    void sendCallSignal(row.actor_id, { type: "accepted", from: me.user.id });
    router.push({ pathname: "/call/[id]", params: { id: row.actor_id, name: prof?.display_name ?? prof?.username ?? "", mode, autostart: "1" } } as never);
  } catch { /* best effort */ }
}

function openFromResponse(response: Notifications.NotificationResponse | null | undefined) {
  const data = response?.notification?.request?.content?.data as Record<string, unknown> | undefined;
  if (data?.kind === "call" && typeof data.notification_id === "string") { const id = data.notification_id; setTimeout(() => { void openCallFromPush(id); }, 400); return; }
  const route = routeForNotificationData(data);
  if (!route) return;
  setTimeout(() => { try { router.push(route as never); } catch { /* router not ready */ } }, 400);
}

function installResponseListener() {
  if (responseListenerInstalled || Platform.OS === "web") return;
  responseListenerInstalled = true;
  try {
    Notifications.addNotificationResponseReceivedListener(openFromResponse);
    void Notifications.getLastNotificationResponseAsync().then(openFromResponse).catch(() => undefined);
  } catch { /* best effort */ }
}

/**
 * تثبيت معالج عرض الإشعارات. بيتنادى من داخل دالة (مش على مستوى الموديول)
 * عشان أي مشكلة في expo-notifications ما توقعش التطبيق وقت الإقلاع.
 */
export function installNotificationHandler() {
  if (handlerInstalled || Platform.OS === "web") return;
  handlerInstalled = true;
  installResponseListener();
  installReceivedListener();
  try {
    Notifications.setNotificationHandler({
      handleNotification: async (incoming) => {
        try {
          const { data: { user } } = await supabase.auth.getUser();
          const preferences = user ? await loadMessageState(user.id) : null;
          const notifications = preferences?.global.notifications ?? true;
          const kind = (incoming?.request?.content?.data as { kind?: string } | null)?.kind;
          const silent = kind !== "prayer-alert" && kind !== "ramadan" && kind !== "call" && (await silenceReasonNow()) !== null; // هدوء الصلاة / الليل / القمر (تنبيه الأذان نفسه مستثنى)
          return {
            shouldShowBanner: notifications && !silent,
            shouldShowList: notifications,
            shouldPlaySound: notifications && !silent && (preferences?.global.sounds ?? true),
            shouldSetBadge: false,
          };
        } catch {
          return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false };
        }
      },
    });
  } catch (error) {
    if (__DEV__) console.warn("[WANAS] تعذّر تثبيت معالج الإشعارات:", error);
  }
}

/**
 * Registers the current device for push notifications and stores the token
 * in the user's own row in public.push_tokens (RLS protected).
 * Returns the token, or null when permission is denied / running on web /
 * push isn't configured for this build.
 */
let currentToken: string | null = null;
let currentFcmToken: string | null = null;
let currentOsToken: string | null = null;

export async function registerForPushNotifications(userId: string): Promise<string | null> {
  if (Platform.OS === "web") return null;
  try {
    installNotificationHandler();
    // المحاكي كمان بيقدر يجيب توكن لو فيه خدمات جوجل، فبنحاول بدل ما نرجع فورًا.
    // أي فشل بيتلقط في الـcatch تحت والتطبيق بيكمل عادي.

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== "granted") {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== "granted") { pushLog(`permission ${status}`); return null; }

    if (Platform.OS === "android") {
      // قناة المكالمات: أعلى أهمية + اهتزاز طويل، عشان «بيرن عليك» يظهر ويرن حتى والتطبيق مقفول
      await Notifications.setNotificationChannelAsync("wanas-calls", {
        name: "المكالمات",
        importance: Notifications.AndroidImportance.MAX,
        sound: "default",
        vibrationPattern: [0, 700, 400, 700, 400, 700],
        lightColor: "#3FB67A",
        enableLights: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd: false,
      });
      await Notifications.setNotificationChannelAsync("wanas", {
        name: "ونس",
        importance: Notifications.AndroidImportance.HIGH,
        sound: "default",
        lightColor: "#F2C85B",
        vibrationPattern: [0, 200, 120, 200],
        enableLights: true,
      });
    }

    const base = {
      user_id: userId,
      platform: Platform.OS,
      // device_id عمود uuid في قاعدة البيانات — اسم الموديل (زي "VKJ-NX9") كان بيرفض الإدخال
      // فالتوكن ما كانش بيتحفظ خالص. بنسيب العمود فاضي وبنحفظ الموديل في بيانات الجهاز المحلية.
      device_id: await stableDeviceId(),
      app_version: Constants.expoConfig?.version ?? null,
      last_seen_at: new Date().toISOString(),
    };

    // Native FCM token (closed-app delivery through Firebase). Independent of the Expo path below.
    let fcmToken: string | null = null;
    if (Platform.OS === "android") {
      try {
        const native = await Notifications.getDevicePushTokenAsync();
        if (typeof native.data === "string" && native.data) {
          fcmToken = `fcm:${native.data}`;
          const { error: fcmError } = await supabase.from("push_tokens").upsert({ ...base, token: fcmToken }, { onConflict: "token" });
          if (fcmError) { fcmToken = null; pushLog(`fcm save failed ${fcmError.message}`); if (__DEV__) console.warn("Could not save FCM token:", fcmError.message); }
        }
      } catch (error) {
        pushLog(`fcm token unavailable ${String((error as Error)?.message ?? error).slice(0, 200)}`);
        if (__DEV__) console.warn("[WANAS] FCM token unavailable:", error);
      }
    }

    let osToken: string | null = null;
    if (fcmToken) {
      const sid = await oneSignalSubscribe(fcmToken.slice(4));
      if (sid) {
        const { error: osErr } = await supabase.from("push_tokens").upsert({ ...base, token: `onesignal:${sid}` }, { onConflict: "token" });
        if (osErr) pushLog(`onesignal save failed ${osErr.message}`); else { osToken = `onesignal:${sid}`; pushLog("registered onesignal"); }
      } else pushLog("onesignal subscribe failed");
    }
    currentOsToken = osToken;

    let token: string | null = null;
    if (true) try {
      const projectId =
        (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
        Constants.easConfig?.projectId;
      const tokenResponse = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
      token = tokenResponse.data;
      const { error } = await supabase.from("push_tokens").upsert({ ...base, token }, { onConflict: "token" });
      if (error) {
        pushLog(`expo save failed ${error.message}`);
        if (__DEV__) console.warn("Could not save push token:", error.message);
        token = null;
      }
    } catch (error) {
      pushLog(`expo token skipped ${String((error as Error)?.message ?? error).slice(0, 200)}`);
      if (__DEV__) console.warn("[WANAS] Expo push token skipped:", error);
    }
    token = token ?? fcmToken;
    if (!token) { pushLog("no token"); return null; }
    pushLog(fcmToken ? "registered fcm" : "registered expo");
    currentFcmToken = fcmToken;
    currentToken = token;
    return token;
  } catch (error) {
    // بناء من غير Firebase (google-services.json) بيرمي ERR_NOTIFICATIONS_* — التطبيق يكمل عادي.
    if (__DEV__) console.warn("[WANAS] تسجيل الإشعارات اتخطى:", error);
    return null;
  }
}

/** Removes this device token, e.g. on sign-out. */
export async function unregisterPushToken(token: string): Promise<void> {
  try {
    await supabase.from("push_tokens").delete().eq("token", token);
  } catch {
    // best effort
  }
}

/** Quiet mode: suppresses alerts while the user browses undisturbed. */
export async function setQuietMode(userId: string, enabled: boolean): Promise<void> {
  setReactionQuiet(enabled);
  try {
    await supabase.from("push_tokens").update({ quiet_mode: enabled }).eq("user_id", userId);
  } catch {
    // best effort
  }
}

/** يشيل توكن الجهاز ده قبل تسجيل الخروج عشان إشعارات الحساب القديم متوصلش للجهاز. */
export async function unregisterCurrentDevice(): Promise<void> {
  if (currentToken) {
    await unregisterPushToken(currentToken);
    currentToken = null;
  }
  if (currentFcmToken) {
    await unregisterPushToken(currentFcmToken);
    currentFcmToken = null;
  }
  if (currentOsToken) {
    await unregisterPushToken(currentOsToken);
    currentOsToken = null;
  }
}
