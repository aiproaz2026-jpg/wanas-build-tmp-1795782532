import AsyncStorage from "@react-native-async-storage/async-storage";
import { playSfx } from "@/lib/sfx";
import { designedAlert, showSnack } from "@/lib/dialog";
import { ActionSheet, type SheetSection } from "@/components/action-sheet";
import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { onChannelStatus, useResync } from "@/lib/resync";
import { getLocalReads, isUnreadHere } from "@/lib/local-read";
import { tr } from "@/lib/i18n-runtime";
import { readCache, writeCache } from "@/lib/swr-cache";
import { peekContentPref } from "@/lib/content-prefs";
import { AppIcon } from "@/components/app-icon";
import { DrawnIcon } from "@/components/premium-ui";
import { PinSettingsRow } from "@/components/pin-lock";
import { View, Text, StyleSheet, FlatList, ActivityIndicator, TextInput, Switch, Platform, BackHandler, DeviceEventEmitter } from "react-native";
import { RefreshControl } from "@/components/sound-refresh-control";
import { Pressable } from "@/components/sound-pressable";
import { SettingsSearch } from "@/components/settings-search";
import { useKeyboardLift } from "@/lib/keyboard-lift";
import { useRouter, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as LocalAuthentication from "expo-local-authentication";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { ScreenShell, Avatar, VerificationBadge } from "@/components/wanas-ui";
import { SectionHeader } from "@/components/section-header";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { onRt } from "@/lib/rt";
import { convsDm, receiptsDm, exportDms } from "@/lib/dm-gw";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { loadMessageState, updateMessageState, withConversation, type MessageGlobalPreferences, type MessageLocalState } from "@/lib/chat-preferences";
import { listenTyping } from "@/lib/typing-signal";
import { MessageLockGate } from "@/components/message-lock-gate";
import { hasPin } from "@/lib/app-pin";
import { ringColorFor } from "@/lib/audience-colors";
import { grantChatAccess } from "@/lib/chat-access";
import { useChatUnlock } from "@/components/chat-unlock";
import { SkeletonBox } from "@/components/skeleton";
import { useTabTheme } from "@/lib/theme-scope";

import { friendlyError } from "@/lib/error-text";
type Conversation = {
  peer_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  last_body: string | null;
  last_type: string | null;
  last_at: string | null;
  last_mine: boolean;
  unread: boolean;
  unread_count: number;
  is_verified: boolean | null;
  verification_tone: string | null;
};

/** تسمية وأيقونة النوع لآخر رسالة في القائمة */
const previewOf = (c: Conversation): { text: string; icon: React.ComponentProps<typeof Ionicons>["name"] | null } => {
  if (c.last_body) return { text: c.last_body, icon: null };
  const t = c.last_type ?? "";
  if (t.startsWith("image")) return { text: "صورة", icon: "image-outline" };
  if (t.startsWith("video")) return { text: "فيديو", icon: "videocam-outline" };
  if (t === "audio") return { text: "رسالة صوتية", icon: "mic-outline" };
  if (t === "file") return { text: "ملف", icon: "document-outline" };
  if (t === "sticker") return { text: "ستيكر", icon: "pricetag-outline" };
  if (t === "location") return { text: "موقع", icon: "location-outline" };
  if (t === "poll") return { text: "استفتاء", icon: "stats-chart-outline" };
  return { text: "", icon: null };
};
type Section = "inbox" | "active" | "archive" | "locked" | "requests" | "settings";
type BlockedUser = { id: string; username: string; display_name: string | null };

const SECTION_TABS: { key: Exclude<Section, "inbox">; label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
  { key: "requests", label: "طلبات الونسة", icon: "mail-unread-outline" },
  { key: "locked", label: "القفل", icon: "lock-closed-outline" },
  { key: "active", label: "النشطون", icon: "radio-outline" },
  { key: "archive", label: "الأرشيف", icon: "archive-outline" },
  { key: "settings", label: "الإعدادات", icon: "settings-outline" },
];

const shownName = (c: { display_name: string; username: string }) => {
  const d = (c.display_name ?? "").trim();
  return d && d.replace(/^@/, "") !== c.username ? d : c.username || d.replace(/^@/, "") || "بدون اسم";
};
const fmtListTime = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso); const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });
  const diff = Math.floor((now.getTime() - d.getTime()) / 86400000);
  if (diff < 7) return d.toLocaleDateString("ar-EG", { weekday: "short" });
  return d.toLocaleDateString("ar-EG", { day: "numeric", month: "short" });
};

/** كروت الاختصارات في أول قائمة الرسائل — كلها بتفتح شاشات موجودة بالفعل */
const SHORTCUTS: { key: string; label: string; icon: React.ComponentProps<typeof Ionicons>["name"]; href: string; params?: Record<string, string> }[] = [
  { key: "ai", label: "مساعد ونس", icon: "sparkles-outline", href: "/ai-chat" },
  { key: "friends", label: "أصدقاء ونس", icon: "people-outline", href: "/friends" },
  { key: "groups", label: "المجموعات", icon: "chatbubbles-outline", href: "/squad" },
  { key: "create", label: "إنشاء مجموعة", icon: "add-circle-outline", href: "/squad", params: { mode: "create" } },
];

function MessagesScreenInner() {
  useThemeContext();
  const { theme } = useTabTheme("messages");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const chatUnlock = useChatUnlock();
  const router = useRouter();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [section, setSection] = useState<Section>("inbox");
  const [menuOpen, setMenuOpen] = useState(false);
  const [focusTo, setFocusTo] = useState<"blocked" | "activity" | null>(null);
  const settingsListRef = useRef<FlatList<BlockedUser>>(null);
  const params = useLocalSearchParams<{ focus?: string }>();
  useEffect(() => {
    if (params.focus === "blocked" || params.focus === "activity") { setSection("settings"); setFocusTo(params.focus); }
  }, [params.focus]);
  useEffect(() => {
    if (section !== "settings" || !focusTo) return;
    const t = setTimeout(() => {
      if (focusTo === "blocked") settingsListRef.current?.scrollToEnd({ animated: true });
      else settingsListRef.current?.scrollToOffset({ offset: 0, animated: true });
      setFocusTo(null);
    }, 450);
    return () => clearTimeout(t);
  }, [section, focusTo]);
  // رجوع من أي قسم لقائمة المحادثات: زر الرجوع بتاع النظام، وإعادة الضغط على تبويب الونسة
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (menuOpen) { setMenuOpen(false); return true; }
      if (section !== "inbox") { setSection("inbox"); return true; }
      return false;
    });
    return () => sub.remove();
  }, [section, menuOpen]));
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener("wanas:tab-reselect", (n: string) => { if (n === "messages") { setMenuOpen(false); setSection("inbox"); } });
    return () => sub.remove();
  }, []);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setToast = (t: string | null) => { if (t) showSnack(t); };
  const [held, setHeld] = useState<{ peer_id: string; status: string }[]>([]);
  const [whoCan, setWhoCan] = useState<"everyone" | "friends" | "nobody">("everyone");
  const [userId, setUserId] = useState<string | null>(null);
  const [localState, setLocalState] = useState<MessageLocalState | null>(null);
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [typingIds, setTypingIds] = useState<string[]>([]);
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  useEffect(() => {
    if (!userId) return;
    const stop = listenTyping(userId, (from, on) => {
      if (typingTimers.current[from]) clearTimeout(typingTimers.current[from]);
      setTypingIds((cur) => (on ? (cur.includes(from) ? cur : [...cur, from]) : cur.filter((x) => x !== from)));
      if (on) typingTimers.current[from] = setTimeout(() => setTypingIds((cur) => cur.filter((x) => x !== from)), 4000);
    });
    return () => { stop(); Object.values(typingTimers.current).forEach(clearTimeout); };
  }, [userId]);
  const [storyRings, setStoryRings] = useState<Record<string, string>>({});
  const peerKey = conversations.map((c) => c.peer_id).sort().join(",");
  const loadRings = useCallback(async () => {
    const ids = peerKey ? peerKey.split(",") : [];
    if (!ids.length) { setStoryRings({}); return; }
    const { data } = await supabase.from("stories").select("user_id, audience").in("user_id", ids).gt("expires_at", new Date().toISOString()).is("deleted_at", null);
    const by = new Map<string, (string | null)[]>();
    for (const r of (data ?? []) as { user_id: string; audience: string | null }[]) by.set(r.user_id, [...(by.get(r.user_id) ?? []), r.audience]);
    const out: Record<string, string> = {};
    by.forEach((aud, id) => { out[id] = ringColorFor(aud) ?? colors.gold; });
    setStoryRings(out);
  }, [peerKey]);
  useEffect(() => { void loadRings(); }, [loadRings]);
  useResync(loadRings, 60000);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [search, setSearch] = useState("");
  const searchRef = useRef<TextInput>(null);
  // الكيبورد: نفس الحل المشترك — القائمة بتسيب مسافة تحتها عشان آخر محادثة ماتتغطاش
  const { lift: kbLift, onLayout: onRootLayout } = useKeyboardLift();
  const [actionConversation, setActionConversation] = useState<Conversation | null>(null);

  const fresh = React.useRef(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const c = await readCache<{ uid: string; conversations: Conversation[]; held: { peer_id: string; status: string }[]; blocked: BlockedUser[] }>("messages");
      if (!live || !c || fresh.current) return;
      const st = await loadMessageState(c.uid).catch(() => null);
      if (!live || fresh.current || !st) return;
      setUserId(c.uid); setLocalState(st); setHeld(c.held ?? []); setBlocked(c.blocked ?? []); setConversations(c.conversations ?? []);
      setLoading(false);
    })();
    return () => { live = false; };
  }, []);

  const load = useCallback(async () => {
    try {
      setError(null);
      const { data: userData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!userData.user) throw new Error("لازم تسجّل الدخول");
      const uid = userData.user.id;
      let convOut: Conversation[] = [];
      let heldOut: { peer_id: string; status: string }[] = [];
      let blockedOut: BlockedUser[] = [];
      setUserId(uid);
      const state = await loadMessageState(uid);
      setLocalState(state);
      fresh.current = true;

      const { data: heldRows } = await supabase.rpc("held_message_peers");
      heldOut = (heldRows ?? []) as { peer_id: string; status: string }[];
      setHeld(heldOut);

      const { data, error: dmError } = await supabase
        .from("direct_messages")
        .select("sender_id, recipient_id, body, media_type, created_at, read_at")
        .or(`sender_id.eq.${uid},recipient_id.eq.${uid}`)
        .order("created_at", { ascending: false })
        .limit(1000);
      if (dmError) throw dmError;

      // «اتسلمت»: أي رسالة وصلت للجهاز بقت متسلمة (علامة واحدة → علامتين رمادي) لحد ما تتفتح المحادثة
      void supabase
        .from("direct_messages")
        .update({ delivered_at: new Date().toISOString() })
        .eq("recipient_id", uid)
        .is("delivered_at", null)
        .then(() => undefined, () => undefined);

      const localReads = await getLocalReads(uid);
      const byPeer = new Map<string, { body: string; type: string | null; at: string; unread: boolean; mine: boolean }>();
      const unreadCounts = new Map<string, number>();
      for (const message of data ?? []) {
        const peer = message.sender_id === uid ? message.recipient_id : message.sender_id;
        if (message.recipient_id === uid && isUnreadHere(message, localReads[peer])) unreadCounts.set(peer, (unreadCounts.get(peer) ?? 0) + 1);
        if (!byPeer.has(peer)) {
          byPeer.set(peer, {
            body: message.body ?? "",
            type: message.media_type ?? null,
            at: message.created_at,
            unread: message.recipient_id === uid && isUnreadHere(message, localReads[peer]),
            mine: message.sender_id === uid,
          });
        }
      }
      // رسايل الشاردز الجديدة: نجمع الأحدث والعدّاد مع القديم
      const gwc = await convsDm();
      for (const c of gwc.data?.convs ?? []) {
        if (c.unread > 0) void receiptsDm(c.peer, { delivered_upto: c.last_at }).then(() => undefined, () => undefined);
        const unreadNew = c.unread > 0 && (!localReads[c.peer] || c.last_at > localReads[c.peer]);
        if (unreadNew) unreadCounts.set(c.peer, (unreadCounts.get(c.peer) ?? 0) + c.unread);
        const cur = byPeer.get(c.peer);
        if (!cur || c.last_at > cur.at) {
          byPeer.set(c.peer, { body: c.last_preview ?? "", type: null, at: c.last_at, unread: unreadNew, mine: c.last_sender === uid });
        } else if (unreadNew && cur) {
          cur.unread = true;
        }
      }
      const peers = [...byPeer.keys()];
      if (!peers.length) {
        setConversations([]);
      } else {
        const { data: profiles, error: profileError } = await supabase
          .from("profiles")
          .select("id, username, display_name, avatar_url, is_verified, verification_tone")
          .in("id", peers);
        if (profileError) throw profileError;
        const list: Conversation[] = (profiles ?? []).map((profile) => {
          const last = byPeer.get(profile.id);
          return {
            peer_id: profile.id,
            username: profile.username,
            display_name: profile.display_name || profile.username,
            avatar_url: profile.avatar_url,
            last_body: (last?.body ?? "").trim() || null,
            last_type: last?.type ?? null,
            last_at: last?.at ?? null,
            last_mine: last?.mine ?? false,
            unread: last?.unread ?? false,
            unread_count: unreadCounts.get(profile.id) ?? 0,
            is_verified: profile.is_verified ?? null,
            verification_tone: profile.verification_tone ?? null,
          };
        });
        convOut = list;
        setConversations(list);
      }
      const { data: blocks, error: blockError } = await supabase.from("blocks").select("blocked_id").eq("blocker_id", uid);
      if (blockError) throw blockError;
      const ids = (blocks ?? []).map((item) => item.blocked_id);
      if (!ids.length) setBlocked([]);
      else {
        const { data: people, error: peopleError } = await supabase.from("profiles").select("id, username, display_name").in("id", ids);
        if (peopleError) throw peopleError;
        blockedOut = (people ?? []) as BlockedUser[];
        setBlocked(blockedOut);
      }
      writeCache("messages", { uid, conversations: convOut, held: heldOut, blocked: blockedOut });
    } catch (e) {
      setError(friendlyError(e, "تعذّر تحميل الرسائل"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
  }, []);

  useResync(load);
  useEffect(() => {
    let active = true;
    (async () => { if (active) await load(); })();
    return () => { active = false; };
  }, [load]);

  const hideFromKey = Object.entries(localState?.conversations ?? {}).filter(([, m]) => m?.hideActivity).map(([id]) => id).sort().join(",");
  useEffect(() => {
    if (!userId) return;
    // supabase.channel بيرجّع نفس القناة لو الاسم متكرر؛ لو قناة قديمة (من شاشة الشات) لسه موجودة نشيلها الأول عشان ما نضيفش presence بعد subscribe
    for (const old of supabase.getChannels()) if (old.topic === "realtime:wanas-messages-presence") void supabase.removeChannel(old);
    const reload = onChannelStatus(() => void load());
    const channel = supabase
      .channel("wanas-messages-presence", { config: { presence: { key: userId } } })
      .on("presence", { event: "sync" }, () => {
        const st = channel.presenceState() as Record<string, Array<{ hideFrom?: string[] }>>;
        setOnlineIds(Object.keys(st).filter((k) => !(st[k] ?? []).every((m) => (m.hideFrom ?? []).includes(userId))));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "direct_messages" }, () => void load())
      .subscribe((status) => {
        reload(status);
        if (status === "SUBSCRIBED" && localState?.global.hideActivity !== true) {
          // hideFrom: أشخاص أخفيت نشاطي عنهم في محادثتهم (بيشيلوني من «متصل» عندهم)
          const hideFrom = hideFromKey ? hideFromKey.split(",") : [];
          void channel.track({ userId, online: true, hideFrom, at: new Date().toISOString() });
        }
      });
    const offRt = onRt((e) => { if (e.t === "dm" || e.t === "resync") void load(); });
    return () => { offRt(); supabase.removeChannel(channel); };
  }, [load, localState?.global.hideActivity, hideFromKey, userId]);

  const scopedConversations = useMemo(() => {
    const meta = localState?.conversations ?? {};
    // «أرشفة المحادثات الصامتة بعد شهر»: صامتة + مفيهاش حاجة جديدة من 30 يوم (مش بتتمسح، بتفضل في الأرشيف)
    const autoOn = peekContentPref("messages", "archiveAuto", false) === true;
    const isArchived = (c: Conversation) => !!meta[c.peer_id]?.archived || (autoOn && !!meta[c.peer_id]?.muted && !c.unread && !!c.last_at && Date.now() - new Date(c.last_at).getTime() > 30 * 86400000);
    return conversations
      .filter((conversation) => {
        const heldRow = held.find((h) => h.peer_id === conversation.peer_id);
        if (section === "requests") return heldRow?.status === "pending";
        if (heldRow) return false; // رسائل محجوزة: مش بتظهر في القوائم العادية
        if (section === "archive") return isArchived(conversation);
        if (section === "locked") return !!meta[conversation.peer_id]?.locked;
        if (section === "active") return onlineIds.includes(conversation.peer_id);
        if (section !== "inbox") return false;
        return !isArchived(conversation) && !meta[conversation.peer_id]?.locked;
      });
  }, [blocked, conversations, held, localState?.conversations, onlineIds, section]);
  const visibleConversations = useMemo(() => {
    const meta = localState?.conversations ?? {};
    return scopedConversations
      .filter((conversation) => !unreadOnly || conversation.unread_count > 0)
      .filter((conversation) => `${conversation.display_name} ${conversation.username}`.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => Number(!!meta[b.peer_id]?.pinned) - Number(!!meta[a.peer_id]?.pinned) || (peekContentPref("messages", "topChats", false) ? Number(!!b.unread) - Number(!!a.unread) : 0) || (b.last_at ?? "").localeCompare(a.last_at ?? ""));
  }, [scopedConversations, localState?.conversations, unreadOnly, search]);
  const requestCount = held.filter((h) => h.status === "pending").length;
  // جرس التنبيهات بيعرض نفس عدّاد شاشة الإشعارات (غير المقروء)، مش طلبات الصداقة
  const [bellUnread, setBellUnread] = useState(0);
  useEffect(() => {
    if (!userId) return undefined;
    let on = true;
    const load = async () => {
      try {
        const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("recipient_id", userId).is("read_at", null).is("hidden_at", null);
        if (on) setBellUnread(count ?? 0);
      } catch { /* تجاهل */ }
    };
    void load();
    const t = setInterval(load, 30000);
    return () => { on = false; clearInterval(t); };
  }, [userId]);
  const unreadCount = scopedConversations.filter((c) => c.unread_count > 0).length;
  const hasPinned = scopedConversations.some((c) => (localState?.conversations ?? {})[c.peer_id]?.pinned);
  useEffect(() => {
    if (!userId) return;
    void AsyncStorage.setItem(`wanas.msg-unread.${userId}`, String(unreadCount)).catch(() => undefined);
  }, [userId, unreadCount]);

  async function answerRequest(peerId: string, accept: boolean) {
    const { error: err } = await supabase.rpc("respond_message_request", { p_sender: peerId, p_accept: accept });
    if (err) { setToast(err.message); return; }
    setToast(accept ? "اتقبلت الونسة وانتقلت للمحادثات" : "اتحذف الطلب");
    await load();
  }

  async function saveConversation(peerId: string, patch: { pinned?: boolean; archived?: boolean; locked?: boolean; muted?: boolean }) {
    if (!userId) return;
    try {
      const state = await updateMessageState(userId, (current) => withConversation(current, peerId, patch));
      setLocalState(state);
      return true;
    } catch {
      setToast("حصلت مشكلة صغيرة، جرّب تاني");
      return false;
    }
  }

  async function toggleMute(peerId: string) {
    if (!userId) return;
    const muted = !!localState?.conversations[peerId]?.muted;
    const result = muted
      ? await supabase.from("muted_users").delete().eq("muter_id", userId).eq("muted_user_id", peerId)
      : await supabase.from("muted_users").insert({ muter_id: userId, muted_user_id: peerId });
    if (result.error && !(muted === false && result.error.code === "23505")) {
      setToast(`تعذّر ${muted ? "إلغاء الكتم" : "كتم المحادثة"}: ${result.error.message}`);
      return;
    }
    if (await saveConversation(peerId, { muted: !muted })) setToast(muted ? "اتلغى كتم المحادثة" : "المحادثة مكتومة");
  }

  async function authenticate(title: string) {
    return chatUnlock.unlock(title);
  }

  async function openConversation(item: Conversation) {
    if (localState?.conversations[item.peer_id]?.locked) {
      if (!(await authenticate("افتح المحادثة المقفولة"))) {
        setToast("المحادثة فضلت مقفولة");
        return;
      }
      grantChatAccess(item.peer_id);
    }
    router.push({ pathname: "/chat/[id]", params: { id: item.peer_id, name: item.display_name } });
  }

  async function blockPerson(item: Conversation) {
    if (!userId) return;
    const { error: blockError } = await supabase.from("blocks").insert({ blocker_id: userId, blocked_id: item.peer_id });
    if (blockError && blockError.code !== "23505") {
      setToast(`تعذّر الحظر: ${blockError.message}`);
      return;
    }
    setToast(tr("تم حظر {0}. الونسة فاضلة قدامك والرسائل محفوظة").replace("{0}", item.display_name ?? ""));
    void load();
  }

  async function deleteConversation(item: Conversation) {
    if (!userId) return;
    const { data, error: deleteError } = await supabase.from("direct_messages")
      .delete()
      .or(`and(sender_id.eq.${userId},recipient_id.eq.${item.peer_id}),and(sender_id.eq.${item.peer_id},recipient_id.eq.${userId})`)
      .select("id");
    if (deleteError) {
      setToast(`تعذّر حذف المحادثة نهائيًا: ${deleteError.message}`);
      return;
    }
    if (!data?.length) {
      // رسايل المخزن الجديد مابتتمسحش من السيرفر: المحادثة بتتخفي من القايمة (أرشيف) بس
      const st = await updateMessageState(userId, (current) => ({ ...current, conversations: { ...current.conversations, [item.peer_id]: { ...(current.conversations[item.peer_id] ?? {}), archived: true } } }));
      setLocalState(st);
      setToast("اتشالت المحادثة من القايمة (محفوظة في الأرشيف)");
      void load();
      return;
    }
    const state = await updateMessageState(userId, (current) => ({
      ...current,
      conversations: Object.fromEntries(Object.entries(current.conversations).filter(([id]) => id !== item.peer_id)),
      hiddenMessageIds: current.hiddenMessageIds.filter((id) => !data.some((row) => row.id === id)),
      savedMessageIds: current.savedMessageIds.filter((id) => !data.some((row) => row.id === id)),
    }));
    setLocalState(state);
    setToast("اتحذفت المحادثة ورسائلها اللي سمحت الصلاحيات بحذفها");
    void load();
  }

  function conversationActions(item: Conversation) {
    setActionConversation(item);
  }

  async function saveGlobal<K extends keyof MessageGlobalPreferences>(key: K, value: MessageGlobalPreferences[K]) {
    if (!userId) return;
    if (key === "appLock" && value === true) {
      if (!(await hasPin())) {
        setToast("حدد رمز PIN الأول (من «رمز PIN» تحت) وبعدها فعّل القفل");
        return;
      }
    }
    try {
      const state = await updateMessageState(userId, (current) => ({ ...current, global: { ...current.global, [key]: value } }));
      setLocalState(state);
      setToast("اتحفظ الإعداد على الجهاز");
    } catch {
      setToast("ما قدرناش نحفظ الإعداد");
    }
  }

  async function unblockPerson(person: BlockedUser) {
    if (!userId) return;
    const { error: unblockError } = await supabase.from("blocks").delete().eq("blocker_id", userId).eq("blocked_id", person.id);
    if (unblockError) setToast(`تعذّر فك الحظر: ${unblockError.message}`);
    else { setToast("اتشال الحظر"); void load(); }
  }

  async function createBackup() {
    if (!userId) return;
    try {
      const { data, error: backupError } = await supabase.from("direct_messages")
        .select("id, sender_id, recipient_id, body, media_type, media_url, created_at, read_at, delivered_at, reply_to, pinned, disappear_after, reaction")
        .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
        .order("created_at", { ascending: false }).limit(5000);
      if (backupError) throw backupError;
      const newer = await exportDms();
      const bundle = JSON.stringify({ exportedAt: new Date().toISOString(), messages: [...(data ?? []), ...newer], localPreferences: localState }, null, 2);
      const uri = `${FileSystem.cacheDirectory}wanas-messages-backup-${Date.now()}.json`;
      await FileSystem.writeAsStringAsync(uri, bundle, { encoding: FileSystem.EncodingType.UTF8 });
      const available = await Sharing.isAvailableAsync();
      if (!available) throw new Error("مشاركة الملفات مش متاحة على الجهاز ده");
      await Sharing.shareAsync(uri, { mimeType: "application/json", dialogTitle: "حفظ نسخة رسائل WANAS" });
      setToast("اتجهز ملف النسخة وفتحنا مشاركة Android؛ اختار مكان آمن تحفظه فيه");
    } catch (e) {
      setToast(`تعذّر إنشاء النسخة الاحتياطية: ${friendlyError(e, "حصل خطأ")}`);
    }
  }

  function renderRequest({ item }: { item: Conversation }) {
    const preview = previewOf(item);
    return (
      <View style={styles.requestCard}>
        <Pressable style={styles.requestHead} onPress={() => router.push({ pathname: "/chat/[id]", params: { id: item.peer_id, name: item.display_name } })} accessibilityRole="button" accessibilityLabel={`فتح طلب ${shownName(item)}`}>
          <Avatar initial={shownName(item).replace(/^@/, "")[0] ?? "؟"} color={colors.surface3} userId={item.peer_id} size={44} />
          <View style={{ flex: 1 }}>
            <View style={styles.nameLine}>
              <Text style={styles.name} numberOfLines={1}>{shownName(item)}</Text>
              {item.is_verified && <VerificationBadge tone={(item.verification_tone as "yellow") ?? "yellow"} small />}
            </View>
            <Text style={styles.requestPreview} numberOfLines={2}>{preview.text || "طلب ونسة"}</Text>
          </View>
        </Pressable>
        <View style={{ flexDirection: "row-reverse", gap: 8 }}>
          <Pressable onPress={() => void answerRequest(item.peer_id, true)} accessibilityRole="button" style={styles.requestAccept}><Text style={styles.requestAcceptText}>قبول</Text></Pressable>
          <Pressable onPress={() => void answerRequest(item.peer_id, false)} accessibilityRole="button" style={styles.requestGhost}><Text style={styles.requestGhostText}>رفض</Text></Pressable>
          <Pressable onPress={() => void blockPerson(item)} accessibilityRole="button" style={styles.requestGhost}><Text style={[styles.requestGhostText, { color: colors.red }]}>حظر</Text></Pressable>
        </View>
      </View>
    );
  }

  function renderConversation({ item }: { item: Conversation }) {
    const meta = localState?.conversations[item.peer_id] ?? {};
    const preview = previewOf(item);
    const online = onlineIds.includes(item.peer_id);
    return (
      <Pressable
        style={[styles.row, item.unread && styles.rowUnread, { backgroundColor: item.unread ? theme.surface2 : theme.surface, borderColor: item.unread ? theme.accent : theme.border, borderRadius: theme.radius }]}
        onPress={() => void openConversation(item)}
        onLongPress={() => conversationActions(item)}
        delayLongPress={350}
        accessibilityRole="button"
        accessibilityLabel={`ونسة مع ${shownName(item)}${item.unread_count ? `، ${item.unread_count} رسالة جديدة` : ""}`}
      >
        <Pressable onPress={() => router.push({ pathname: "/user/[id]", params: { id: item.peer_id } })} accessibilityRole="button" accessibilityLabel="عرض الملف الشخصي" hitSlop={4}>
          <View style={[styles.avatarWrap, storyRings[item.peer_id] ? { borderColor: storyRings[item.peer_id], borderWidth: 2.5 } : null]}>
            <Avatar initial={shownName(item).replace(/^@/, "")[0] ?? "؟"} color={colors.surface3} userId={item.peer_id} size={50} />
          </View>
          {online && <View style={styles.onlineDot} />}
        </Pressable>
        <View style={styles.rowText}>
          <View style={styles.nameLine}>
            <Text style={[styles.name, item.unread && styles.unread]} numberOfLines={1}>{shownName(item)}</Text>
            {item.is_verified && <VerificationBadge tone={(item.verification_tone as "yellow") ?? "yellow"} small />}
            {meta.pinned && <DrawnIcon name="pin-outline" size={11} color={colors.goldText} />}
            {meta.muted && <DrawnIcon name="notifications-off-outline" size={11} color={colors.muted} />}
            {meta.locked && <DrawnIcon name="lock-closed-outline" size={11} color={colors.goldText} />}
            {blocked.some((b) => b.id === item.peer_id) && <Text style={{ color: colors.red, fontSize: 10, fontWeight: "700" }}>{tr("محظور")}</Text>}
          </View>
          <View style={styles.previewLine}>
            {preview.icon && !typingIds.includes(item.peer_id) ? <DrawnIcon name={preview.icon} size={12} color={colors.muted} /> : null}
            <Text numberOfLines={1} style={[styles.preview, item.unread && styles.previewUnread, typingIds.includes(item.peer_id) && { color: colors.green, fontFamily: "Cairo_700Bold" }]}>
              {typingIds.includes(item.peer_id) ? tr("يكتب الآن") : <>{item.last_mine && preview.text ? "أنت: " : ""}{preview.text || "ابدأ الونسة…"}</>}
            </Text>
          </View>
        </View>
        <View style={styles.rowEnd}>
          <Text style={[styles.rowTime, item.unread && { color: colors.goldText }]}>{fmtListTime(item.last_at)}</Text>
          {item.unread_count > 0 ? (
            <View style={styles.unreadPill}><Text style={styles.unreadPillText}>{item.unread_count > 99 ? "99+" : item.unread_count}</Text></View>
          ) : meta.pinned ? (
            <DrawnIcon name="pin-outline" size={12} color={colors.muted} />
          ) : (
            <View style={{ height: 18 }} />
          )}
        </View>
      </Pressable>
    );
  }

  useEffect(() => {
    void supabase.rpc("get_message_settings").then(({ data }) => {
      const w = (data as { who_can_message?: string } | null)?.who_can_message;
      if (w === "friends" || w === "nobody" || w === "everyone") setWhoCan(w);
    });
  }, []);
  async function saveWhoCan(v: "everyone" | "friends" | "nobody") {
    const prev = whoCan;
    setWhoCan(v);
    const { error: err } = await supabase.rpc("set_message_settings", { p_who: v });
    if (err) { setWhoCan(prev); designedAlert("تعذّر الحفظ", err.message); }
  }
  const global = localState?.global;
  const actionMeta = actionConversation ? localState?.conversations[actionConversation.peer_id] ?? {} : {};
  const menuSections: SheetSection[] = actionConversation ? [
    {
      key: "chat",
      items: [
        {
          key: "pin",
          label: actionMeta.pinned ? "فك تثبيت المحادثة" : "تثبيت المحادثة",
          icon: "pin-outline",
          hint: actionMeta.pinned ? "هترجع لترتيب آخر رسالة" : "تفضل فوق القائمة",
          onPress: () => { const target = actionConversation; setActionConversation(null); void saveConversation(target.peer_id, { pinned: !actionMeta.pinned }); },
        },
        {
          key: "mute",
          label: actionMeta.muted ? "إلغاء كتم المحادثة" : "كتم المحادثة",
          icon: "notifications-off-outline",
          hint: actionMeta.muted ? "هترجع تنبهك تاني" : "بدون تنبيهات لحد ما تفكّه",
          onPress: () => { const target = actionConversation; setActionConversation(null); void toggleMute(target.peer_id); },
        },
        {
          key: "lock",
          label: actionMeta.locked ? "إلغاء قفل المحادثة" : "قفل المحادثة بالبصمة",
          icon: "lock-closed-outline",
          hint: "بتحتاج تحقق الجهاز قبل الفتح",
          onPress: () => {
            const target = actionConversation;
            setActionConversation(null);
            void (async () => {
              const next = !actionMeta.locked;
              if (next && !(await authenticate("تحقق لتفعيل قفل المحادثة"))) { setToast("ما تمش تفعيل القفل لأن التحقق ما نجحش"); return; }
              await saveConversation(target.peer_id, { locked: next });
            })();
          },
        },
        {
          key: "archive",
          label: actionMeta.archived ? "إلغاء الأرشفة" : "أرشفة المحادثة",
          icon: "archive-outline",
          hint: actionMeta.archived ? "هترجع للقائمة الرئيسية" : "تتشال من القائمة الرئيسية",
          onPress: () => { const target = actionConversation; setActionConversation(null); void saveConversation(target.peer_id, { archived: !actionMeta.archived }); },
        },
      ],
    },
    {
      key: "danger",
      title: "خيارات تانية",
      items: [
        {
          key: "block",
          label: "حظر صاحبها",
          icon: "ban-outline",
          danger: true,
          onPress: () => {
            const target = actionConversation;
            setActionConversation(null);
            designedAlert("حظر الحساب", `تأكيد حظر ${target.display_name}؟`, [
              { text: "إلغاء", style: "cancel" },
              { text: "حظر", style: "destructive", onPress: () => void blockPerson(target) },
            ]);
          },
        },
        {
          key: "delete",
          label: "حذف المحادثة نهائيًا",
          icon: "trash-outline",
          danger: true,
          hint: "مش هينفع نرجّعها",
          onPress: () => {
            const target = actionConversation;
            setActionConversation(null);
            designedAlert("حذف نهائي", "هنحاول حذف رسائل المحادثة من قاعدة البيانات. الإجراء لا يمكن التراجع عنه.", [
              { text: "إلغاء", style: "cancel" },
              { text: "احذف", style: "destructive", onPress: () => void deleteConversation(target) },
            ]);
          },
        },
      ],
    },
  ] : [];
  return (
    <ScreenShell>
      <View style={{ flex: 1, backgroundColor: theme.bg }} onLayout={onRootLayout}>
      {chatUnlock.element}
      <SectionHeader
        title="الرسائل"
        bg={theme.bg}
        text={theme.text}
        muted={theme.muted}
        accent={theme.accent}
        accentText={theme.accentText}
        border={theme.border}
        bellCount={bellUnread}
        settingsLabel="إعدادات الرسائل"
        bellLabel="التنبيهات"
        onSettings={() => { playSfx("tab"); setSection("settings"); }}
        onMenu={() => { playSfx("tab"); setMenuOpen(true); }}
        onBell={() => router.push("/notifications" as never)}
      />
      <View style={styles.menuBar}>
        {section !== "inbox" && (() => {
          const cur = SECTION_TABS.find((t) => t.key === section);
          return cur ? (
            <Pressable onPress={() => { playSfx("tab"); setSection("inbox"); }} style={styles.menuChip} accessibilityRole="button" accessibilityLabel={cur.label}>
              <Ionicons name={cur.icon} size={16} color={colors.ink} />
              <Text style={styles.menuChipText} numberOfLines={1}>{cur.label}</Text>
              <Ionicons name="close" size={16} color={colors.ink} />
            </Pressable>
          ) : null;
        })()}
      </View>
      {section === "settings" ? (
        <FlatList
          ref={settingsListRef}
          data={blocked}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.settingsList}
          ListHeaderComponent={(
            <View style={{ gap: 12 }}>
              <SettingsSearch />
              <Text style={styles.sectionTitle}>الخصوصية</Text>
              <GlobalSwitch label="إخفاء حالة النشاط" hint="لكل المحادثات على الجهاز ده" value={global?.hideActivity ?? false} onChange={(v) => void saveGlobal("hideActivity", v)} />
              <GlobalSwitch label="إخفاء الكتابة" hint="لكل المحادثات على الجهاز ده" value={global?.hideTyping ?? false} onChange={(v) => void saveGlobal("hideTyping", v)} />
              <GlobalSwitch label="إشعار القراءة" hint="لو اتقفل، الطرف الآخر هيشوف تم التسليم فقط" value={global?.readReceipts ?? true} onChange={(v) => void saveGlobal("readReceipts", v)} />
              <View style={{ gap: 8, backgroundColor: colors.surface2, borderRadius: 14, padding: 12 }}>
                <Text style={{ color: colors.text, fontSize: 14, fontWeight: "700", textAlign: "right" }}>مين يقدر يراسلني</Text>
                <Text style={{ color: colors.muted, fontSize: 12, textAlign: "right" }}>بيتطبّق من السيرفر: اللي مش مسموح له مش هيقدر يبعتلك. اللي كلمته إنت أولًا يقدر يرد عليك.</Text>
                <View style={{ flexDirection: "row-reverse", gap: 8 }}>
                  {([["everyone", "الجميع"], ["friends", "الأصدقاء بس"], ["nobody", "محدش"]] as const).map(([k, l]) => (
                    <Pressable key={k} onPress={() => void saveWhoCan(k)} style={{ flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: whoCan === k ? colors.gold : colors.surface3 }}>
                      <Text style={{ color: whoCan === k ? "#1a1a1a" : colors.text, fontSize: 13, fontWeight: "700" }}>{l}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <Text style={styles.sectionTitle}>الشكل</Text>
              <Pressable style={styles.utilityRow} onPress={() => router.push("/chat-theme" as never)} accessibilityRole="button" accessibilityLabel="ثيم الونسة">
                <DrawnIcon name="color-palette-outline" size={17} color={colors.text} />
                <View style={{ flex: 1 }}><Text style={styles.utilityTitle}>ثيم الونسة</Text><Text style={styles.utilityHint}>شكل الرسائل والمحادثة والمجالس</Text></View>
                <Ionicons name="chevron-back" size={17} color={colors.muted} />
              </Pressable>
              <Text style={styles.sectionTitle}>عام</Text>
              <GlobalSwitch label="الإشعارات" hint="يتحكم في عرض التنبيهات داخل التطبيق؛ تنبيهات الخلفية من إعدادات Android" value={global?.notifications ?? true} onChange={(v) => void saveGlobal("notifications", v)} />
              <GlobalSwitch label="الأصوات" hint="يكتم صوت التنبيهات أثناء استخدام التطبيق" value={global?.sounds ?? true} onChange={(v) => void saveGlobal("sounds", v)} />
              <GlobalSwitch label="قفل الونسة" hint="بالبصمة أو رمز PIN لما تخرج من التطبيق أو ترجع له" value={global?.appLock ?? false} onChange={(v) => void saveGlobal("appLock", v)} />
              <PinSettingsRow />
              <Pressable style={styles.utilityRow} onPress={() => void createBackup()}>
                <DrawnIcon name="cloud-download-outline" size={17} color={colors.text} />
                <View style={{ flex: 1 }}><Text style={styles.utilityTitle}>النسخ الاحتياطي</Text><Text style={styles.utilityHint}>مشاركة ملف JSON لآخر 5000 رسالة وتفضيلاتك</Text></View>
                <Ionicons name="chevron-back" size={17} color={colors.muted} />
              </Pressable>
              <Text style={styles.sectionTitle}>المحادثات المحظورة</Text>
              {blocked.length === 0 && <Text style={styles.emptyInline}>مفيش حسابات محظورة.</Text>}
            </View>
          )}
          renderItem={({ item }) => (
            <View style={styles.blockedRow}>
              <Text style={styles.name}>{item.display_name ?? item.username}</Text>
              <Pressable onPress={() => void unblockPerson(item)}><Text style={styles.unblock}>فك الحظر</Text></Pressable>
            </View>
          )}
          ListEmptyComponent={null}
        />
      ) : (
        <>
          {(section === "inbox" || section === "active" || section === "archive" || section === "locked" || section === "requests") && (
            <View style={styles.searchWrap}>
              <DrawnIcon name="search-outline" size={17} color={colors.muted} />
              <TextInput ref={searchRef} style={styles.search} placeholder="ابحث بالاسم أو @المستخدم" placeholderTextColor={colors.muted} value={search} onChangeText={setSearch} />
            </View>
          )}
          {loading ? (
            <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 14 }}>
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <View key={i} style={{ flexDirection: "row-reverse", alignItems: "center", gap: 12 }}>
                  <SkeletonBox width={52} height={52} radius={26} />
                  <View style={{ flex: 1, gap: 8 }}>
                    <SkeletonBox width={i % 2 ? "42%" : "58%"} height={13} />
                    <SkeletonBox width={i % 3 ? "70%" : "52%"} height={11} />
                  </View>
                </View>
              ))}
            </View>
          ) : error ? (
            <View style={{ paddingHorizontal: 16, paddingTop: 24, gap: 10 }}>
              <Text style={styles.error}>{error}</Text>
              <Pressable onPress={() => { setRefreshing(true); void load(); }} style={{ alignSelf: "center", paddingHorizontal: 18, paddingVertical: 10, borderRadius: 14, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ color: colors.text, fontSize: 13 }}>جرّب تاني</Text>
              </Pressable>
            </View>
          ) : (
            <FlatList
              data={visibleConversations}
              keyExtractor={(conversation) => conversation.peer_id}
              initialNumToRender={10}
              maxToRenderPerBatch={8}
              windowSize={9}
              removeClippedSubviews
              contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 28 + kbLift, gap: 10, flexGrow: 1 }}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colors.goldText} />}
              ListHeaderComponent={section === "inbox" ? (
                <View style={{ gap: 10 }}>
                  <View style={styles.shortcutRow}>
                    {SHORTCUTS.map((s) => (
                      <Pressable
                        key={s.key}
                        onPress={() => { playSfx("tab"); router.push({ pathname: s.href, params: s.params } as never); }}
                        style={[styles.shortcutCard, { backgroundColor: theme.surface, borderColor: s.key === "ai" ? theme.accent : theme.border, borderRadius: theme.radius }]}
                        accessibilityRole="button"
                        accessibilityLabel={s.label}
                      >
                        <View style={[styles.shortcutIco, { backgroundColor: theme.surface2, borderColor: theme.border }]}>{
                          <DrawnIcon name={s.icon} size={20} color={s.key === "ai" ? theme.accent : theme.text} />
                        }</View>
                        <Text style={[styles.shortcutLabel, { color: theme.text }]} numberOfLines={2}>{s.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                  {hasPinned && (
                    <View style={styles.pinHead}>
                      <DrawnIcon name="pin-outline" size={13} color={theme.muted} />
                      <Text style={[styles.pinHeadText, { color: theme.muted }]}>المحادثات المثبتة</Text>
                    </View>
                  )}
                  <Pressable onPress={() => router.push("/ai-chat" as never)} style={[styles.banner, { backgroundColor: theme.surface, borderColor: theme.accent, borderRadius: theme.radius }]} accessibilityRole="button" accessibilityLabel="مساعدك في WANAS">
                    <View style={[styles.bannerBtn, { backgroundColor: theme.accent }]}>
                      <Text style={[styles.bannerBtnTx, { color: theme.accentText }]}>ابدأ الآن</Text>
                      <DrawnIcon name="arrow-back" size={12} color={theme.accentText} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.aiName, { color: theme.text }]}>مساعدك في WANAS</Text>
                      <Text style={[styles.aiSub, { color: theme.muted }]} numberOfLines={1}>اسأله أو اطلب منه أي حاجة، بيرد عليك فورًا</Text>
                    </View>
                    <View style={[styles.aiAv, { backgroundColor: theme.surface2, borderColor: theme.accent }]}><AppIcon name="sparkle" size={26} /></View>
                  </Pressable>
                  <View style={styles.chipRow}>
                    <Pressable onPress={() => { playSfx("tab"); setMenuOpen(true); }} style={[styles.chipIcon, { backgroundColor: theme.surface2, borderColor: theme.border }]} accessibilityRole="button" accessibilityLabel="فلتر المحادثات">
                      <DrawnIcon name="options-outline" size={16} color={theme.text} />
                    </Pressable>
                    <Pressable onPress={() => setUnreadOnly(false)} style={[styles.chip, { backgroundColor: unreadOnly ? theme.surface2 : theme.accent, borderColor: unreadOnly ? theme.border : theme.accent }]} accessibilityRole="button">
                      <Text style={[styles.chipTx, { color: unreadOnly ? theme.text : theme.accentText }]}>الكل</Text>
                    </Pressable>
                    <Pressable onPress={() => setUnreadOnly(true)} style={[styles.chip, { backgroundColor: unreadOnly ? theme.accent : theme.surface2, borderColor: unreadOnly ? theme.accent : theme.border }]} accessibilityRole="button">
                      <Text style={[styles.chipTx, { color: unreadOnly ? theme.accentText : theme.text }]}>{unreadCount > 0 ? `غير المقروء ${unreadCount}` : "غير المقروء"}</Text>
                    </Pressable>
                    <Pressable onPress={() => router.push("/squad" as never)} style={[styles.chip, { backgroundColor: theme.surface2, borderColor: theme.border }]} accessibilityRole="button">
                      <Text style={[styles.chipTx, { color: theme.text }]}>مجموعات</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
              ListEmptyComponent={(
                <View style={styles.emptyState}>
                  <AppIcon name={section === "locked" ? "lock" : section === "archive" ? "briefcase" : section === "active" ? "record" : "chat"} size={52} />
                  <Text style={styles.empty}>{section === "archive" ? "لا توجد محادثات مؤرشفة" : section === "locked" ? "مفيش محادثات مقفولة" : section === "active" ? "مفيش حد ظاهر نشط دلوقتي" : "مفيش ونسات لسه. ابدأ ونسة من صفحة أي صاحب."}</Text>
                  {section === "archive" && <Text style={styles.emptySub}>المحادثات المؤرشفة مش هتظهر في القائمة الرئيسية.</Text>}
                  {section === "locked" && <Text style={styles.emptySub}>المحادثات المقفولة بتتفتح ببصمة أو رمز قفل الجهاز.</Text>}
                </View>
              )}
              renderItem={section === "requests" ? renderRequest : renderConversation}
            />
          )}
        </>
      )}
      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="الرسائل"
        sections={[{ key: "msg-sections", items: SECTION_TABS.map((tab) => ({ key: tab.key, label: tab.label, icon: tab.icon, badge: tab.key === "requests" && requestCount > 0 ? String(requestCount) : null, onPress: () => setSection(tab.key) })).concat([
          { key: "starred", label: tr("رسائل مميزة"), icon: "star-outline" as never, badge: null, onPress: () => router.push("/starred" as never) },
          { key: "blocked-list", label: tr("المحظورين"), icon: "ban-outline" as never, badge: blocked.length ? String(blocked.length) : null, onPress: () => { setSection("settings"); setFocusTo("blocked"); } },
          { key: "activity-status", label: tr("حالة النشاط"), icon: "pulse-outline" as never, badge: null, onPress: () => { setSection("settings"); setFocusTo("activity"); } },
        ] as never) }]}
      />
      <ActionSheet
        visible={!!actionConversation}
        onClose={() => setActionConversation(null)}
        title={actionConversation ? shownName(actionConversation) : "المحادثة"}
        subtitle={actionConversation ? `@${actionConversation.username}` : null}
        sections={menuSections}
      />
      </View>
    </ScreenShell>
  );
}

function GlobalSwitch({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.switchRow}>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.gold, false: colors.surface3 }} thumbColor={colors.text} />
      <View style={{ flex: 1 }}>
        <Text style={styles.switchLabel}>{label}</Text>
        <Text style={styles.switchHint}>{hint}</Text>
      </View>
    </View>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  aiRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.gold, padding: 12, marginBottom: 2 },
  shortcutRow: { flexDirection: "row-reverse", gap: 8, paddingTop: 2 },
  shortcutCard: { flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 12, paddingHorizontal: 4, borderWidth: 1, minHeight: 96 },
  shortcutIco: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  shortcutLabel: { fontSize: 11.5, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "center", lineHeight: 16 },
  pinHead: { flexDirection: "row-reverse", alignItems: "center", gap: 6, paddingHorizontal: 2, paddingTop: 2 },
  pinHeadText: { fontSize: 12, fontFamily: "Cairo_600SemiBold" },
  banner: { flexDirection: "row-reverse", alignItems: "center", gap: 12, padding: 12, borderWidth: 1.5 },
  bannerBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, paddingHorizontal: 12, minHeight: 36, borderRadius: 18 },
  bannerBtnTx: { fontSize: 12.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  chipRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  chipTx: { fontSize: 12.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  chipIcon: { width: 38, height: 36, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  aiAv: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.surface2, borderWidth: 2, borderColor: colors.gold, alignItems: "center", justifyContent: "center" },
  aiName: { color: colors.text, fontSize: 15.5, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  aiSub: { color: colors.muted, fontSize: 12, fontFamily: "Cairo_400Regular", textAlign: "right" },
  aiPill: { backgroundColor: colors.gold, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 2 },
  aiPillTx: { color: colors.ink, fontSize: 11, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  menuBar: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  menuBtn: { width: 46, height: 46, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  menuDot: { position: "absolute", top: 8, right: 9, width: 9, height: 9, borderRadius: 5, backgroundColor: "#9B6DE8" },
  menuChip: { flexDirection: "row-reverse", alignItems: "center", gap: 6, height: 38, borderRadius: 19, paddingHorizontal: 14, backgroundColor: colors.gold, maxWidth: "70%" },
  menuChipText: { color: colors.ink, fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold", flexShrink: 1 },
  tabs: { flexDirection: "row-reverse", justifyContent: "space-around", paddingHorizontal: 10, paddingVertical: 8, gap: 6 },
  tab: { flex: 1, minWidth: 0, minHeight: 56, borderRadius: 14, backgroundColor: colors.surface, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 2, borderWidth: 1, borderColor: colors.border },
  tabActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  tabBadge: { position: "absolute", top: -6, right: -10, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: "#9B6DE8", alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  tabBadgeText: { color: "#fff", fontSize: 10, fontFamily: "Cairo_700Bold" },
  tabText: { color: colors.muted, fontSize: 10.5, maxWidth: "100%", fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  tabTextActive: { color: colors.ink },
  search: { flex: 1, paddingVertical: 11, color: colors.text, textAlign: "right", fontFamily: "Cairo_600SemiBold" },
  searchWrap: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginHorizontal: 16, marginVertical: 8, paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, color: colors.text, textAlign: "right" },
  error: { color: colors.red, textAlign: "center", marginTop: 16, paddingHorizontal: 20 },
  empty: { color: colors.muted, textAlign: "center", marginTop: 12, fontSize: 14 },
  emptySub: { color: colors.muted, textAlign: "center", marginTop: 6, fontSize: 12 },
  emptyInline: { color: colors.muted, textAlign: "right", fontSize: 12, marginVertical: 8 },
  emptyState: { flex: 1, minHeight: 280, alignItems: "center", justifyContent: "center", padding: 28 },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 20, padding: 12, borderWidth: 1, borderColor: colors.border },
  rowUnread: { borderColor: colors.gold, backgroundColor: colors.surface2 },
  rowText: { flex: 1, gap: 3 },
  rowEnd: { alignItems: "center", justifyContent: "space-between", gap: 6, minHeight: 44, paddingVertical: 2 },
  rowTime: { color: colors.muted, fontSize: 10.5, fontFamily: "Cairo_600SemiBold" },
  avatarWrap: { borderRadius: 27, padding: 2, borderWidth: 1.5, borderColor: "transparent" },
  avatarOnline: { borderColor: colors.green },
  onlineDot: { position: "absolute", bottom: 2, left: 2, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.green, borderWidth: 2, borderColor: colors.surface },
  nameLine: { flexDirection: "row-reverse", alignItems: "center", gap: 5 },
  name: { color: colors.text, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 15, textAlign: "right", flexShrink: 1 },
  unread: { color: colors.goldText },
  previewLine: { flexDirection: "row-reverse", alignItems: "center", gap: 4 },
  preview: { color: colors.muted, fontSize: 12.5, textAlign: "right", flexShrink: 1 },
  previewUnread: { color: colors.text, fontFamily: "Cairo_600SemiBold" },
  unreadPill: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: "#9B6DE8", alignItems: "center", justifyContent: "center" },
  unreadPillText: { color: "#FFFFFF", fontSize: 10.5, fontFamily: "Cairo_700Bold" },
  requestCard: { backgroundColor: colors.surface, borderRadius: 20, padding: 12, gap: 10, borderWidth: 1, borderColor: colors.gold },
  requestHead: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  requestPreview: { color: colors.muted, fontSize: 12.5, textAlign: "right", marginTop: 2 },
  requestAccept: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  requestAcceptText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  requestGhost: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  requestGhostText: { color: colors.text, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  settingsList: { padding: 16, paddingBottom: 38, gap: 10 },
  sectionTitle: { color: colors.goldText, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", marginTop: 8, marginBottom: 2 },
  switchRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: colors.border },
  switchLabel: { color: colors.text, fontSize: 14, textAlign: "right" },
  switchHint: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 3, lineHeight: 16 },
  utilityRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, padding: 15, borderWidth: 1, borderColor: colors.border },
  utilityTitle: { color: colors.text, fontSize: 14, fontWeight: "700", textAlign: "right" },
  utilityHint: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 3 },
  blockedRow: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", padding: 13, backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  unblock: { color: colors.goldText, fontSize: 12, fontWeight: "700" },

})));

/** قفل الونسة بيتلفّ حول شاشة المحادثات بس (مش التطبيق كله). */
export default function MessagesScreen() {
  return (
    <MessageLockGate>
      <MessagesScreenInner />
    </MessageLockGate>
  );
}
