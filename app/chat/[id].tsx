import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MessageLockGate } from "@/components/message-lock-gate";
import { onChannelStatus, useResync } from "@/lib/resync";
import * as Network from "expo-network";
import { peerPref } from "@/lib/peer-prefs";
import { tr } from "@/lib/i18n-runtime";
import { sendTypingTo, listenTyping } from "@/lib/typing-signal";
import { markLocalRead } from "@/lib/local-read";
import { refreshTabBadges } from "@/lib/tab-badges";
import { peekContentPref } from "@/lib/content-prefs";
import { linkify, URL_RE, openAnyLink } from "@/components/link-text";
import Svg, { Defs, Pattern, Path, Rect } from "react-native-svg";
import { IText } from "@/components/app-icon";
import { ScreenGuard } from "@/components/screen-guard";
import { Dimensions, PanResponder, I18nManager } from "react-native";
import * as Haptics from "expo-haptics";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  FlatList,
  TextInput,
  Platform,
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  Linking,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as MediaLibrary from "expo-media-library/legacy";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { saveToDevice } from "@/lib/media";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeyboardLift, reportKeyboardSnapshot, setKbMetrics, useKbLiftMode, setKbLiftMode, type KbLiftMode } from "@/lib/keyboard-lift";
import { setNativeKeyboardPad } from "@/modules/keyboard-insets";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useLocalSearchParams, useRouter, Stack } from "expo-router";
import { supabase } from "@/lib/supabase";
import { SkeletonBox } from "@/components/skeleton";
import { playUiSound } from "@/lib/ui-sounds";
import { translateText, targetLangLabel } from "@/lib/translate";
import { colors, reactions } from "@/constants/wanas";
import { Avatar } from "@/components/wanas-ui";
import { AttachmentBag, type BagPayload } from "@/components/attachment-bag";
import { uploadDmMedia, uploadMedia, parseMediaRef, signedMediaUrl } from "@/lib/media";
import { ClipPlayer } from "@/components/clip-player";

import { themedStyles } from "@/lib/theme-runtime";
import { StickerPicker } from "@/components/sticker-picker";
import { GifPicker } from "@/components/gif-picker";
import { useThemeContext } from "@/lib/theme-provider";
import { useTabTheme } from "@/lib/theme-scope";
import { ChatBackdrop } from "@/components/chat-backdrop";
import { createAudioPlayer, useAudioRecorder, useAudioRecorderState, requestRecordingPermissionsAsync, RecordingPresets } from "expo-audio";
import * as Clipboard from "expo-clipboard";
import * as LocalAuthentication from "expo-local-authentication";
import { VoiceNote } from "@/components/voice-note";
import { EmojiPicker } from "@/components/emoji-picker";
import { loadMessageState, updateMessageState, type MessageLocalState, type ScheduledMessage } from "@/lib/chat-preferences";
import { consumeChatAccess } from "@/lib/chat-access";
import { useChatUnlock } from "@/components/chat-unlock";
import { friendlyDmError, escapeLike } from "@/lib/dm-errors";
import { invokeChain } from "@/lib/fn-chain";
import { onRt } from "@/lib/rt";
import { sendDm, listDms, dmUpdate, dmDelete, dmClaimViewed, receiptsDm, convsDm, mergeDms, archiveOlderDms } from "@/lib/dm-gw";
import { reportCrash } from "@/lib/crash-report";
import { designedAlert, showSnack } from "@/lib/dialog";
import { ActionSheet, type SheetItem, type SheetSection } from "@/components/action-sheet";
import { friendlyError } from "@/lib/error-text";
type DM = {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  media_url: string | null;
  media_type: string | null;
  created_at: string;
  read_at: string | null;
  played_at?: string | null;
  delivered_at: string | null;
  reply_to: string | null;
  pinned: boolean;
  disappear_after: string | null;
  unlock_at: string | null;
  viewed_once: boolean;
  view_seconds?: number | null;
  viewed_at: string | null;
  reaction: string | null;
  edited_at?: string | null;
  /** رسالة لسه بتتبعت (مؤقتة على الجهاز) — بتظهر بحالة «بيتبعت» */
  pending?: boolean;
};

function wallClockMs() {
  return Date.now();
}

function ChatWallpaper() {
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
      <Defs>
        <Pattern id="wnsPat" width="44" height="44" patternUnits="userSpaceOnUse">
          <Path d="M22 14 L30 22 L22 30 L14 22 Z" fill="none" stroke="#F2C85B" strokeOpacity="0.07" strokeWidth="1" />
        </Pattern>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#wnsPat)" />
    </Svg>
  );
}

function DaySeparator({ iso }: { iso: string }) {
  const d = new Date(iso);
  const t = new Date();
  const y = new Date(); y.setDate(t.getDate() - 1);
  const label = d.toDateString() === t.toDateString() ? "النهارده" : d.toDateString() === y.toDateString() ? "امبارح" : d.toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: d.getFullYear() === t.getFullYear() ? undefined : "numeric" });
  return <View style={styles.daySep}><Text style={styles.daySepTx}>{label}</Text></View>;
}
const REACTION_MAP = Object.fromEntries(reactions.map((r) => [r.type, r]));

const MEDIA_LABELS: Record<string, string> = {
  audio: "رسالة صوتية",
  video: "فيديو",
  sticker: "ستيكر",
  file: "ملف",
  location: "موقع على الخريطة",
  contact: "جهة اتصال",
  poll: "استفتاء",
};

const FWD_MARK = "↪ ";
const FWD_EMPTY = "رسالة محوّلة";

/** نص مختصر للرسالة (للرد المقتبس والرد من الشريط) */
function messageSummary(m?: DM | null): string {
  if (!m) return "الرسالة الأصلية مش موجودة";
  const body = (m.body ?? "").trim();
  if (body) return body;
  if (m.media_type) return MEDIA_LABELS[m.media_type] ?? (m.media_type.startsWith("image") ? "صورة" : "مرفق");
  return "رسالة";
}

/** كل تنبيهات الشاشة بتمر على سناك ونس بدل توست محلي */
function setToast(text: string | null) {
  if (text) showSnack(text);
}

function reactionOf(type: string | null) {
  if (!type) return null;
  return REACTION_MAP[type] ?? { type, emoji: type, color: "#9A9AA5" };
}

/** صف تفاصيل في كارت «معلومات الرسالة» */
function ReceiptRow({ icon, label, value, done }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; done: boolean }) {
  return (
    <View style={styles.receiptRow}>
      <View style={[styles.receiptIcon, done && styles.receiptIconDone]}>
        <Ionicons name={icon} size={16} color={done ? colors.goldText : colors.muted} />
      </View>
      <Text style={styles.receiptLabel}>{label}</Text>
      <Text style={[styles.receiptValue, done && { color: colors.goldText }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

let mentionSeq = 0;

function ChatScreenInner() {
  const chatUnlock = useChatUnlock();
  const { colorScheme } = useThemeContext();  const { theme: chatTheme } = useTabTheme("chat");
  const { id: peerId, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const router = useRouter();
  const [messages, setMessages] = useState<DM[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [accessChecked, setAccessChecked] = useState(false);
  const [replyTo, setReplyTo] = useState<DM | null>(null);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [playing, setPlaying] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<Record<string, string>>({});
  // التفريغ بأمر المستخدم بس: مفيش تفريغ تلقائي لما الرسالة تظهر (توفير للـAPI وللخصوصية).
  // المستخدم بيدوس زرار «تفريغ» في فقاعة الرسالة الصوتية.

  async function transcribeMessage(id: string, path: string) {
    setTranscripts((c) => ({ ...c, [id]: "..." }));
    const r = await invokeChain(["ai-stt2", "transcribe"], { path });
    const text = r?.text;
    if (!text) {
      setTranscripts((c) => { const n = { ...c }; delete n[id]; return n; });
      setToast("التفريغ مش متاح دلوقتي، جرّب بعدين");
      return;
    }
    setTranscripts((c) => ({ ...c, [id]: text }));
  }
  const [bagOpen, setBagOpen] = useState(false);
  const [bagKind, setBagKind] = useState<import("@/lib/media").BagKind | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [mentionList, setMentionList] = useState<{ id: string; username: string; display_name: string | null }[]>([]);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [translated, setTranslated] = useState<Record<string, string>>({});
  const [translating, setTranslating] = useState<string | null>(null);
  const [localState, setLocalState] = useState<MessageLocalState | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<DM | null>(null);
  const [editing, setEditing] = useState<DM | null>(null);
  const [receiptMessage, setReceiptMessage] = useState<DM | null>(null);
  const [onceMessage, setOnceMessage] = useState<DM | null>(null);
  const [onceLeft, setOnceLeft] = useState(0);
  useEffect(() => {
    if (!onceMessage) return;
    let left = onceMessage.view_seconds ?? 60;
    setOnceLeft(left);
    const t = setInterval(() => {
      left -= 1;
      setOnceLeft(left);
      if (left <= 0) { clearInterval(t); setOnceMessage(null); }
    }, 1000);
    return () => clearInterval(t);
  }, [onceMessage]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [pendingForward, setPendingForward] = useState<DM | null>(null);
  const [forwardUsers, setForwardUsers] = useState<{ id: string; username: string; display_name: string | null }[]>([]);
  const [forwardSearch, setForwardSearch] = useState("");
  // «تنزيل الصور الواردة تلقائيًا (واي فاي بس)»
  const [onWifi, setOnWifi] = useState(true);
  const [manualImg, setManualImg] = useState<Record<string, true>>({});
  useEffect(() => {
    void Network.getNetworkStateAsync().then((n) => setOnWifi(n.type === Network.NetworkStateType.WIFI || n.type === Network.NetworkStateType.ETHERNET)).catch(() => undefined);
  }, []);
  const autoImages = peekContentPref("messages", "mediaAuto", true) !== false && onWifi;
  const [starredIds, setStarredIds] = useState<string[]>([]);
  const [forwardSel, setForwardSel] = useState<string[]>([]);
  const [online, setOnline] = useState(false);
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [reqState, setReqState] = useState<"none" | "waiting" | "incoming">("none");
  const reqStateRef = useRef<"none" | "waiting" | "incoming">("none");
  useEffect(() => { reqStateRef.current = reqState; if (reqState !== "none") setTyping(false); }, [reqState]);
  const [recording, setRecording] = useState(false);
  const [cancelRecording, setCancelRecording] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 250);
  const micPressed = useRef(false);
  const recordingRef = useRef(false);
  const cancelRef = useRef(false);
  const micStartX = useRef(0);
  const lastTap = useRef<{ id: string; at: number } | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveChannel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  // قناة «بيكتب» المشتركة بين الطرفين: الاسم ثابت من ترتيب المعرّفين، فاللي بيبعت واللي بيسمع على نفس القناة.
  const typingChan = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const meta = localState?.conversations[peerId ?? ""] ?? {};
  async function toggleTranslate(m: DM) {
    if (!m.body) return;
    if (translated[m.id]) {
      setTranslated((prev) => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
      return;
    }
    setTranslating(m.id);
    try {
      const out = await translateText(m.body);
      if (out) setTranslated((prev) => ({ ...prev, [m.id]: out }));
      else setToast("الترجمة مش متاحة دلوقتي، جرّب تاني");
    } catch {
      setToast("الترجمة مش متاحة دلوقتي، جرّب تاني");
    } finally {
      setTranslating(null);
    }
  }
  // حفظ تلقائي للصور الواردة في معرض الهاتف (اختياري لكل ونسة) — بدون الصور لمرة واحدة
  const autoSaving = useRef(false);
  useEffect(() => {
    if (!meta.autoSaveMedia || !me || Platform.OS === "web" || autoSaving.current) return;
    const todo = messages.filter((m) => m.recipient_id === me && m.media_type?.startsWith("image") && !m.viewed_once && mediaUrls[m.id]);
    if (!todo.length) return;
    autoSaving.current = true;
    void (async () => {
      try {
        const key = `wanas.autosaved.${me}`;
        const done = new Set<string>(JSON.parse((await AsyncStorage.getItem(key)) ?? "[]"));
        const fresh = todo.filter((m) => !done.has(m.id)).slice(0, 10);
        if (!fresh.length) return;
        const perm = await MediaLibrary.requestPermissionsAsync(true);
        if (!perm.granted) return;
        for (const m of fresh) {
          try {
            const uri = await saveToDevice(mediaUrls[m.id], `wanas-${m.id}.jpg`, { track: false });
            await MediaLibrary.saveToLibraryAsync(uri);
            done.add(m.id);
          } catch { /* نكمّل باقي الصور */ }
        }
        await AsyncStorage.setItem(key, JSON.stringify([...done].slice(-500)));
      } finally {
        autoSaving.current = false;
      }
    })();
  }, [messages, mediaUrls, meta.autoSaveMedia, me]);

  const listRef = useRef<FlatList<DM>>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchHit, setSearchHit] = useState<string | null>(null);
  const searchMatches = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return [] as DM[];
    return messages.filter((m) => String(m.body ?? "").toLowerCase().includes(q));
  }, [messages, searchQ]);
  const listData = searchOpen && searchQ.trim() ? searchMatches : messages;
  useEffect(() => {
    if (!searchQ.trim()) { setSearchHit(null); return; }
    setSearchHit(searchMatches[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQ]);
  function stepSearch(dir: 1 | -1) {
    if (!searchMatches.length) return;
    const cur = searchMatches.findIndex((m) => m.id === searchHit);
    const next = ((cur < 0 ? 0 : cur) + dir + searchMatches.length) % searchMatches.length;
    const id = searchMatches[next].id;
    setSearchHit(id);
    const idx = listData.findIndex((m) => m.id === id);
    if (idx >= 0) listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
  }
  const [trayOpen, setTrayOpen] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  // الكيبورد: نفس الحل المشترك لكل الشاشات (lib/keyboard-lift) — قياس الـime insets الحقيقي.
  const { lift: kbPad, kb: kbHeight, onLayout: onRootLayout } = useKeyboardLift();
  // سويتش تشخيص (نسخة تجريبية بس): بيبدّل طريقة رفع شريط الكتابة فوق الكيبورد.
  // js = padding في JS، native = وسادة على جذر RN من الطبقة الأصلية، sticky = KeyboardStickyView.
  const kbMode = useKbLiftMode();
  const composerRef = useRef<View>(null);
  useEffect(() => {
    void AsyncStorage.getItem("wanas:kbmode").then((v) => { if (v === "native" || v === "sticky" || v === "js") setKbLiftMode(v as KbLiftMode); }).catch(() => undefined);
  }, []);
  useEffect(() => {
    setKbMetrics({ mode: kbMode });
    try { setNativeKeyboardPad(kbMode === "native"); } catch { /* الموديول مش موجود */ }
    void AsyncStorage.setItem("wanas:kbmode", kbMode).catch(() => undefined);
  }, [kbMode]);
  const jsLift = kbMode === "js" ? kbPad : 0;
  const kbNow = useRef(0);
  kbNow.current = kbHeight;
  useEffect(() => {
    const measure = () => {
      composerRef.current?.measureInWindow((_x, y, _w, h) => {
        const winH = Dimensions.get("window").height;
        setKbMetrics({
          composerY: Math.round(y),
          composerBottom: Math.round(y + h),
          keyboardTop: Math.round(winH - kbNow.current),
          mode: kbMode,
        });
      });
    };
    measure();
    const iv = setInterval(measure, 600);
    const t = setTimeout(() => clearInterval(iv), 8000);
    return () => { clearInterval(iv); clearTimeout(t); };
  }, [kbHeight, kbMode]);
  // لو المستخدم ركّز على خانة الكتابة والكيبورد فضل صفر بعد ثانية ونص، ده عطل حقيقي على الجهاز —
  // بنبعته للسيرفر بالأرقام عشان يبان من جهاز أي مستخدم من غير adb.
  const zeroKbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reportZeroKb = useCallback(() => {
    if (zeroKbTimer.current) clearTimeout(zeroKbTimer.current);
    zeroKbTimer.current = setTimeout(() => { if (kbHeight <= 0) reportKeyboardSnapshot("zero-while-typing"); }, 1500);
  }, [kbHeight]);
  // أرقام الكيبورد للسيرفر: أول ما الشات يفتح (حتى لو الكيبورد مقفول) وأول ما يظهر —
  // عشان لو عبدالله لسه شايف مشكلة، الأرقام تبان من جهازه على طول.
  useEffect(() => { reportKeyboardSnapshot("open"); }, []);
  const kbShownReported = useRef(false);
  useEffect(() => {
    if (kbHeight > 0 && !kbShownReported.current) { kbShownReported.current = true; reportKeyboardSnapshot("shown"); }
    else if (kbHeight === 0) kbShownReported.current = false;
  }, [kbHeight]);
  // الكيبورد لما يفتح: القائمة (inverted) تروح لآخر رسالة عند أوفست 0
  useEffect(() => {
    if (kbPad <= 0) return undefined;
    const t = setTimeout(() => { try { listRef.current?.scrollToOffset({ offset: 0, animated: false }); } catch { /* تجاهل */ } }, 90);
    return () => clearTimeout(t);
  }, [kbPad]);

  // لما الكيبورد يفتح: آخر رسالة تفضل ظاهرة (القائمة مقلوبة، فآخر رسالة عند offset صفر)
  useEffect(() => {
    if (kbHeight <= 0) return undefined;
    const t = setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 90);
    return () => clearTimeout(t);
  }, [kbHeight]);
  const peerLabel = meta.nickname || (name ?? "").replace(/^@/, "") || "الونسة";
  const messageById = useMemo(() => {
    const map = new Map<string, DM>();
    for (const item of messages) map.set(item.id, item);
    return map;
  }, [messages]);

  /** يروح للرسالة نفسها في القائمة وينوّرها لحظة */
  const jumpToMessage = useCallback((id: string) => {
    const index = messages.findIndex((item) => item.id === id);
    if (index < 0) {
      showSnack("الرسالة دي مش في آخر 200 رسالة");
      return;
    }
    listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
    setHighlightId(id);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightId(null), 1800);
  }, [messages]);

  const olderBusy = useRef(false);
  const noMoreOlder = useRef(false);
  /** تحميل تلقائي للأقدم عند السكرول لفوق: الجدول القديم + البوابة + الأرشيف. */
  const loadOlder = useCallback(async () => {
    if (!me || !peerId || olderBusy.current || noMoreOlder.current) return;
    const oldest = messages[messages.length - 1];
    if (!oldest) return;
    olderBusy.current = true;
    try {
      const [oldRes, gw, arch] = await Promise.all([
        supabase.from("direct_messages").select("*")
          .or(`and(sender_id.eq.${me},recipient_id.eq.${peerId}),and(sender_id.eq.${peerId},recipient_id.eq.${me})`)
          .lt("created_at", oldest.created_at).order("created_at", { ascending: false }).limit(100),
        listDms(peerId, { limit: 100, before: oldest.created_at }),
        archiveOlderDms(peerId, me, oldest.created_at, 100),
      ]);
      const hidden = new Set(localState?.hiddenMessageIds ?? []);
      const batch = mergeDms(mergeDms((oldRes.data ?? []) as DM[], (gw.data?.messages ?? []) as unknown as DM[]), arch as unknown as DM[]).filter((m) => !hidden.has(m.id));
      const have = new Set(messages.map((m) => m.id));
      const fresh = batch.filter((m) => !have.has(m.id));
      if (!fresh.length) { if (!oldRes.error && !gw.error) noMoreOlder.current = true; return; }
      setMessages((cur) => { const ids = new Set(cur.map((m) => m.id)); return [...cur, ...fresh.filter((m) => !ids.has(m.id))]; });
    } finally { olderBusy.current = false; }
  }, [me, peerId, messages, localState]);

  const load = useCallback(async () => {
    if (!me || !peerId || !accessChecked) return;
    const [oldRes, gw] = await Promise.all([
      supabase
        .from("direct_messages")
        .select("*")
        .or(`and(sender_id.eq.${me},recipient_id.eq.${peerId}),and(sender_id.eq.${peerId},recipient_id.eq.${me})`)
        .order("created_at", { ascending: false })
        .limit(200),
      listDms(peerId, { limit: 200 }),
    ]);
    const gwIds = new Set((gw.data?.messages ?? []).map((x) => x.id));
    const data = mergeDms((oldRes.data ?? []) as DM[], (gw.data?.messages ?? []) as unknown as DM[]).slice(0, 200);
    const error = oldRes.error && gw.error ? oldRes.error : null;
    if (error) {
      setToast(`تعذّر تحميل المحادثة: ${error.message}`);
    } else {
      const hidden = new Set(localState?.hiddenMessageIds ?? []);
      setMessages((data as DM[]).filter((message) => !hidden.has(message.id)));
    }
    setLoading(false);
    void supabase.from("starred_messages").select("message_id").eq("user_id", me).then(({ data: st }) => setStarredIds(((st ?? []) as { message_id: string }[]).map((r) => r.message_id)));

    // إيصالات القراءة اختيارية حسب إعداد المستخدم.
    const chatMeta = localState?.conversations[peerId ?? ""];
    const { data: heldRows } = await supabase.rpc("held_message_peers");
    const isHeld = ((heldRows ?? []) as { peer_id: string }[]).some((h) => h.peer_id === peerId);
    const noReceipts = localState?.global.readReceipts === false || chatMeta?.readReceipts === false || chatMeta?.restricted || isHeld || peekContentPref("messages", "readReceipts", true) === false;
    if (noReceipts && me && peerId && !isHeld) void markLocalRead(me, peerId).then(() => refreshTabBadges());
    const unread = noReceipts ? [] : (data ?? []).filter((m) => m.recipient_id === me && !m.read_at);
    if (unread.length) {
      const nowIso = new Date().toISOString();
      const newUnread = unread.filter((m) => gwIds.has(m.id));
      const oldUnread = unread.filter((m) => !gwIds.has(m.id));
      if (newUnread.length) {
        const upto = newUnread.reduce((a, m) => (m.created_at > a ? m.created_at : a), newUnread[0].created_at);
        const r = await receiptsDm(peerId, { read_upto: upto, delivered_upto: upto });
        if (r.error) void reportCrash({ phase: "launch", message: `read receipt gw: ${r.error.message}` });
      }
      if (oldUnread.length) {
        const { error: readErr } = await supabase
          .from("direct_messages")
          .update({ read_at: nowIso, delivered_at: nowIso })
          .in("id", oldUnread.map((m) => m.id));
        if (readErr) void reportCrash({ phase: "launch", message: `read receipt: ${readErr.message}` });
      }
    }
  }, [accessChecked, localState, me, peerId]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void (async () => {
        const { data } = await supabase.auth.getUser();
        const userId = data.user?.id ?? null;
        if (!active) return;
        if (!userId) {
          setToast("لازم تسجّل الدخول الأول");
          setLoading(false);
          return;
        }
        const state = await loadMessageState(userId);
        const mu = state.conversations[peerId ?? ""]?.muteUntil;
        if (mu && mu < Date.now() && peerId) {
          // انتهى الكتم المؤقت: شيل الكتم
          await supabase.from("muted_users").delete().eq("muter_id", userId).eq("muted_user_id", peerId);
          void updateMessageState(userId, (cur) => ({ ...cur, conversations: { ...cur.conversations, [peerId]: { ...(cur.conversations[peerId] ?? {}), muteUntil: undefined, muted: false } } }));
        }
        if (state.conversations[peerId ?? ""]?.locked && !consumeChatAccess(peerId ?? "")) {
          try {
            const okUnlock = await chatUnlock.unlock("افتح المحادثة المقفولة");
            if (!okUnlock) {
              if (active) {
                setToast("المحادثة فضلت مقفولة");
                setLoading(false);
                if (router.canGoBack()) router.back();
                else router.replace("/(tabs)/messages");
              }
              return;
            }
          } catch {
            if (active) {
              setToast("التحقق بالبصمة أو رمز الجهاز مش متاح");
              setLoading(false);
              if (router.canGoBack()) router.back();
              else router.replace("/(tabs)/messages");
            }
            return;
          }
        }
        if (active) {
          setMe(userId);
          setLocalState(state);
          setAccessChecked(true);
        }
      })();
    }, 0);
    return () => { active = false; clearTimeout(timer); };
  }, [peerId, router]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await load();
    })();
    return () => {
      active = false;
    };
  }, [load]);
  useResync(load, 30000);

  useEffect(() => {
    if (!me || !peerId) return;
    return onRt((e) => {
      if (e.t === "resync" || (e.t === "dm" && (e.from === peerId || e.from === me))) {
        if (e.t === "dm" && e.from === peerId) { playUiSound("receive"); setTyping(false); }
        void load();
      } else if (e.t === "typing" && reqStateRef.current === "none" && (!e.from || e.from === peerId)) {
        const on = e.on !== false;
        setTyping(on);
        if (typingTimer.current) clearTimeout(typingTimer.current);
        if (on) typingTimer.current = setTimeout(() => setTyping(false), 4000);
      }
    });
  }, [me, peerId, load]);

  // «بيكتب» من قناة المستخدم الخاصة (نفس اللي الإرسال بيروح عليها: typing-to-<الطرف التاني>)
  useEffect(() => {
    if (!me || !peerId) return undefined;
    const stop = listenTyping(me, (from, on) => {
      if (from !== peerId || reqStateRef.current !== "none") return;
      setTyping(on);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      if (on) typingTimer.current = setTimeout(() => setTyping(false), 4000);
    });
    return stop;
  }, [me, peerId]);

  useEffect(() => {
    if (!me || !peerId) return;
    const roomId = [me, peerId].sort().join(":");
    const hideActivity = localState?.global.hideActivity || meta.hideActivity;
    const reloadOnResub = onChannelStatus(() => load());
    const channel = supabase
      .channel(`dm-live-${roomId}-${Date.now()}`, { config: { presence: { key: me } } })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "direct_messages" },
        (payload) => {
          const row = (payload as { eventType?: string; new?: { sender_id?: string; recipient_id?: string } }).new;
          if (payload.eventType === "INSERT" && row?.sender_id !== me && row?.recipient_id === me) {
            playUiSound("receive");
            setTyping(false);
          }
          load();
        }
      )
      .on("presence", { event: "sync" }, () => {
        setOnline(Object.keys(channel.presenceState()).includes(peerId));
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload?.userId === peerId && reqStateRef.current === "none") {
          const on = Boolean(payload.typing);
          setTyping(on);
          if (typingTimer.current) clearTimeout(typingTimer.current);
          if (on) typingTimer.current = setTimeout(() => setTyping(false), 4000); // لو الإشارة وقفت (التطبيق اتقفل) نشيل «يكتب الآن» بعد ٤ ثواني
        }
      })
      .subscribe((status) => {
        reloadOnResub(status);
        if (status === "SUBSCRIBED" && !hideActivity) {
          void channel.track({ userId: me, online: true, at: new Date().toISOString() });
        }
      });
    liveChannel.current = channel;
    const tch = supabase
      .channel(`dm-typing-${roomId}`)
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if ((payload as { from?: string } | null)?.from === peerId && reqStateRef.current === "none") {
          const on = Boolean((payload as { typing?: boolean }).typing);
          setTyping(on);
          if (typingTimer.current) clearTimeout(typingTimer.current);
          if (on) typingTimer.current = setTimeout(() => setTyping(false), 4000);
        }
      })
      .subscribe();
    typingChan.current = tch;
    return () => {
      liveChannel.current = null;
      typingChan.current = null;
      supabase.removeChannel(channel);
      supabase.removeChannel(tch);
    };
  }, [localState?.global.hideActivity, load, me, meta.hideActivity, peerId]);

  useEffect(() => {
    if (!me || localState?.global.hideActivity) return;
    // لو تاب الرسايل شغّال بنفس القناة وعامل track خلاص، ما نعيدش الاشتراك
    if (supabase.getChannels().some((c) => c.topic === "realtime:wanas-messages-presence")) return;
    const presence = supabase.channel("wanas-messages-presence", { config: { presence: { key: me } } });
    presence.subscribe((status) => {
      if (status === "SUBSCRIBED") void presence.track({ userId: me, online: true, hideFrom: meta.hideActivity && peerId ? [peerId] : [], at: new Date().toISOString() });
    });
    return () => { void supabase.removeChannel(presence); };
  }, [localState?.global.hideActivity, me, meta.hideActivity, peerId]);

  const updateLocal = useCallback(async (update: (state: MessageLocalState) => MessageLocalState) => {
    if (!me) return;
    const state = await updateMessageState(me, update);
    setLocalState(state);
  }, [me]);

  function onMessageTap(message: DM, at: number) {
    const previous = lastTap.current;
    if (previous?.id === message.id && at - previous.at <= 340) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      tapTimer.current = null;
      lastTap.current = null;
      void react(message, message.reaction === "❤️" ? "" : "❤️");
      return;
    }
    lastTap.current = { id: message.id, at };
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => {
      setReceiptMessage(message);
      tapTimer.current = null;
    }, 360);
  }

  async function startVoiceRecording() {
    micPressed.current = true;
    cancelRef.current = false;
    setCancelRecording(false);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted || !micPressed.current) {
        if (!permission.granted) setToast("اسمح باستخدام الميكروفون عشان تسجل رسالة صوتية");
        return;
      }
      await recorder.prepareToRecordAsync();
      if (!micPressed.current) {
        await recorder.stop();
        return;
      }
      recorder.record();
      recordingRef.current = true;
      setRecording(true);
    } catch (error) {
      micPressed.current = false;
      recordingRef.current = false;
      setRecording(false);
      setToast(friendlyError(error, "مش قادر أبدأ التسجيل دلوقتي"));
    }
  }

  async function finishVoiceRecording() {
    micPressed.current = false;
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setRecording(false);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri || cancelRef.current || (recorderState.durationMillis ?? 0) < 600) {
        setToast(cancelRef.current ? "اتلغى التسجيل" : "التسجيل قصير جدًا");
        return;
      }
      if (!me) return;
      setSending(true);
      const mediaUrl = await uploadDmMedia(me, { uri, name: `voice-${wallClockMs()}.m4a`, mime: "audio/mp4", kind: "audio" });
      const { error } = await sendDm({
        sender_id: me,
        recipient_id: peerId,
        body: "رسالة صوتية",
        media_type: "audio",
        media_url: mediaUrl,
        disappear_after: defaultDisappear(),
        reply_to: replyTo?.id ?? null,
      });
      if (error) throw error;
      setReplyTo(null);
      setToast("اتبعتت الرسالة الصوتية");
    } catch (error) {
      setToast(error instanceof Error ? `تعذّر إرسال الصوت: ${error.message}` : "تعذّر إرسال الصوت");
    } finally {
      setSending(false);
    }
  }

  useEffect(() => () => {
    if (tapTimer.current) clearTimeout(tapTimer.current);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
  }, []);

  async function sendSticker(path: string) {
    if (!me || sending) return;
    setSending(true);
    const { error } = await sendDm({
      sender_id: me,
      recipient_id: peerId,
      body: "ستيكر",
      media_type: "sticker",
      media_url: path,
      disappear_after: defaultDisappear(),
      reply_to: replyTo?.id ?? null,
    });
    setSending(false);
    if (error) setToast(`الستيكر مش اتبعت: ${error.message}`);
    else {
      setReplyTo(null);
      void load();
    }
  }
  function startEdit(m: DM) {
    setSelectedMessage(null);
    setReplyTo(null);
    setEditing(m);
    setDraft(m.body ?? "");
  }

  async function saveEdit() {
    const target = editing;
    const body = draft.trim();
    if (!target || !body || !me || sending) return;
    if (body === (target.body ?? "").trim()) { setEditing(null); setDraft(""); return; }
    setSending(true);
    const at = new Date().toISOString();
    const { error } = await dmUpdate(target.id, peerId as string, { body, edited_at: at }, me);
    setSending(false);
    if (error) { setToast("تعذّر تعديل الرسالة، جرّب تاني"); return; }
    setMessages((current) => current.map((x) => (x.id === target.id ? { ...x, body, edited_at: at } : x)));
    setEditing(null);
    setDraft("");
    playUiSound("send");
    setToast("اتعدلت الرسالة");
  }

  async function send(extra?: Partial<DM>) {
    if (editing && !extra) { await saveEdit(); return; }
    const body = draft.trim();
    if ((!body && !extra?.media_url) || !me || sending) return;
    setSending(true);
    setDraft("");
    const replyTarget = replyTo?.id ?? null;
    const payload = {
      sender_id: me,
      recipient_id: peerId,
      body: body || (extra?.media_type ? "" : ""),
      ...extra,
      reply_to: replyTarget,
    };
    // فقاعة مؤقتة تظهر فورًا بحالة «بيتبعت» لحد ما السيرفر يرد
    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimistic: DM = {
      id: tempId,
      sender_id: me,
      recipient_id: peerId,
      body: payload.body ?? "",
      media_url: extra?.media_url ?? null,
      media_type: extra?.media_type ?? null,
      created_at: new Date().toISOString(),
      read_at: null,
      delivered_at: null,
      reply_to: replyTarget,
      pinned: false,
      disappear_after: null,
      unlock_at: null,
      viewed_once: false,
      viewed_at: null,
      reaction: null,
      pending: true,
    };
    setMessages((current) => [optimistic, ...current]);
    const { error } = await sendDm(payload);
    setSending(false);
    if (error) {
      setMessages((current) => current.filter((item) => item.id !== tempId));
      setDraft(body);
      setToast(friendlyDmError(error.message));
    } else {
      playUiSound("send");
      setReplyTo(null);
      await load();
    }
  }

  async function sendGif(url: string) {
    if (!me || sending) return;
    setSending(true);
    const { error } = await sendDm({
      sender_id: me,
      recipient_id: peerId,
      body: "",
      media_type: "image",
      media_url: url,
      reply_to: replyTo?.id ?? null,
    });
    setSending(false);
    if (error) setToast(friendlyDmError(error.message, "الـGIF مش اتبعت"));
    else {
      setReplyTo(null);
      void load();
    }
  }
  /** منشن في الرسائل: @بيجيب مستخدمين حقيقيين، واللي تختاره بيوصله إشعار. */
  async function mentionSomeone(u: { id: string; username: string }) {
    setDraft((d) => d.replace(/@([\p{L}\p{N}_]{0,20})$/u, `@${u.username} `));
    setMentionList([]);
    if (me) {
      await supabase.from("notifications").insert({
        recipient_id: u.id,
        actor_id: me,
        kind: "mention",
        payload: { chat: peerId, text: "ذكرك في محادثة" },
      });
    }
  }
  async function loadReqState() {
    if (!peerId || !me) return;
    const { data: heldRows } = await supabase.rpc("held_message_peers");
    if (((heldRows ?? []) as { peer_id: string; status: string }[]).some((h) => h.peer_id === peerId && h.status === "pending")) { setReqState("incoming"); return; }
    const { data: st } = await supabase.rpc("message_request_status", { p_peer: peerId });
    setReqState(st === "pending" ? "waiting" : "none");
  }
  async function blockPeerFromRequest() {
    if (!me) return;
    const { error: e1 } = await supabase.from("blocks").insert({ blocker_id: me, blocked_id: peerId });
    if (e1 && e1.code !== "23505") { showSnack("ما قدرناش نحظره، جرّب تاني"); return; }
    await supabase.rpc("respond_message_request", { p_sender: peerId, p_accept: false });
    showSnack("اتحظر الشخص ده");
    router.back();
  }
  async function reportPeer(reason: string) {
    if (!me) return;
    const { error: e1 } = await supabase.from("content_reports").insert({ reporter_id: me, reported_user_id: peerId, reason, status: "open", kind: "user" });
    showSnack(e1 ? "البلاغ ما اتبعتش، جرّب تاني" : "وصلنا بلاغك، شكرًا");
  }
  async function answerReq(accept: boolean) {
    const { error: err } = await supabase.rpc("respond_message_request", { p_sender: peerId, p_accept: accept });
    if (err) { showSnack("ما قدرناش ننفّذ الطلب، جرّب تاني"); return; }
    setReqState("none");
    if (!accept) router.back();
  }
  useEffect(() => { void loadReqState(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peerId, me, messages.length]);
  async function togglePin(m: DM) {
    const { error } = await dmUpdate(m.id, peerId as string, { pinned: !m.pinned, pinned_at: !m.pinned ? new Date().toISOString() : null });
    if (error) setToast(`تعذّر تثبيت الرسالة: ${error.message}`);
    else {
      setSelectedMessage(null);
      void load();
    }
  }

  async function react(m: DM, reaction: string) {
    if (m.pending) { setToast("الرسالة لسه بتتبعت، جرّب بعد لحظة"); return; }
    const { error } = await dmUpdate(m.id, peerId as string, { reaction: reaction || null });
    if (error) setToast(`التفاعل ما اتحفظش: ${error.message}`);
    else {
      void load();
      // إشارة لحظية للطرف التاني عشان التفاعل يظهر عنده من غير ما يعمل تحديث
      void supabase.rpc("dm_rt_signal", { p_peer: peerId, p_id: m.id }).then(() => undefined, () => undefined);
    }
    setSelectedMessage(null);
  }

  async function saveMessageLocally(m: DM) {
    if (!me) return;
    const exists = localState?.savedMessageIds.includes(m.id);
    await updateLocal((state) => ({
      ...state,
      savedMessageIds: exists ? state.savedMessageIds.filter((id) => id !== m.id) : [...state.savedMessageIds, m.id],
    }));
    setSelectedMessage(null);
    setToast(exists ? "اتشالت من المحفوظات على الجهاز" : "اتحفظت في محفوظات الرسائل على الجهاز");
  }

  async function deleteForMe(m: DM) {
    if (!me) return;
    await updateLocal((state) => ({ ...state, hiddenMessageIds: [...new Set([...state.hiddenMessageIds, m.id])] }));
    setMessages((current) => current.filter((item) => item.id !== m.id));
    setSelectedMessage(null);
    setToast("اختفت من محادثتك على الجهاز ده فقط");
  }

  async function deleteForEveryone(m: DM) {
    if (!me || m.sender_id !== me) {
      setToast("تقدر تحذف للجميع الرسالة اللي أنت باعتها بس");
      return;
    }
    const { error } = await dmDelete(m.id, peerId as string, me);
    if (error) {
      setToast(`ماقدرناش نحذفها للجميع: ${error?.message ?? "مفيش صلاحية كفاية"}`);
      return;
    }
    if (m.media_url && !/^https?:\/\//i.test(m.media_url)) {
      const ref = parseMediaRef(m.media_url);
      if (ref.path.startsWith(`${me}/`)) {
        const { error: storageError } = await supabase.storage.from(ref.bucket).remove([ref.path]);
        if (storageError) setToast("اتحذفت الرسالة للجميع، لكن الملف نفسه محتاج تنظيف من التخزين");
      }
    }
    setMessages((current) => current.filter((item) => item.id !== m.id));
    setSelectedMessage(null);
  }

  async function openForward(message: DM) {
    if (!me) return;
    if (message.viewed_once) { setToast("الرسالة دي تتشاف مرة واحدة ومينفعش تتحوّل"); return; }
    if (message.sender_id !== me && (await peerPref<boolean>(message.sender_id, "messages", "allowForward", true)) === false) {
      setToast("صاحب الرسالة مش مسمّح بتحويلها");
      return;
    }
    setPendingForward(message);
    setSelectedMessage(null);
    setForwardSel([]);
    // الأحدث تواصلًا الأول، وبعدين باقي الناس
    const { data: recent } = await supabase.from("direct_messages").select("sender_id, recipient_id, created_at").or(`sender_id.eq.${me},recipient_id.eq.${me}`).order("created_at", { ascending: false }).limit(300);
    const order: string[] = [];
    const gwc = await convsDm();
    for (const c of [...(gwc.data?.convs ?? [])].sort((a, b) => (a.last_at < b.last_at ? 1 : -1))) if (c.peer !== me && !order.includes(c.peer)) order.push(c.peer);
    for (const r of (recent ?? []) as { sender_id: string; recipient_id: string }[]) {
      const other: string = r.sender_id === me ? r.recipient_id : r.sender_id;
      if (other !== me && !order.includes(other)) order.push(other);
    }
    const { data, error } = await supabase.from("profiles").select("id, username, display_name").neq("id", me).order("display_name").limit(200);
    if (error) {
      setToast(`تعذّر تحميل الأشخاص للتحويل: ${error.message}`);
      return;
    }
    const all = (data ?? []) as { id: string; username: string; display_name: string | null }[];
    const rank = (id: string) => { const i = order.indexOf(id); return i === -1 ? 9999 : i; };
    setForwardUsers([...all].sort((x, y) => rank(x.id) - rank(y.id)));
    setForwardSearch("");
    setForwardOpen(true);
  }

  async function forwardMessage(m: DM, recipientIds: string[]) {
    if (!me || !recipientIds.length) return;
    const raw = (m.body ?? "").startsWith(FWD_MARK) ? (m.body ?? "").slice(FWD_MARK.length) : (m.body ?? "");
    let okCount = 0;
    let lastErr = "";
    for (const recipientId of recipientIds) {
      const { error } = await sendDm({
        sender_id: me,
        recipient_id: recipientId,
        body: `${FWD_MARK}${raw || FWD_EMPTY}`,
        media_type: m.media_type,
        media_url: m.media_url,
      });
      if (error) lastErr = error.message; else okCount += 1;
    }
    if (okCount === 0) setToast(`تعذّر تحويل الرسالة: ${lastErr}`);
    else if (okCount < recipientIds.length) setToast(`اتحولت لـ ${okCount} من ${recipientIds.length}`);
    else setToast(recipientIds.length > 1 ? `اتحولت لـ ${okCount} محادثات` : "اتحولت الرسالة");
    setForwardOpen(false);
    setSelectedMessage(null);
  }

  /** «رسايل بتختفي كمان 24 ساعة»: للونسات الجديدة اللي أنا بدأتها بس (أول رسالة مني ومؤقتة). */
  function defaultDisappear(): string | null {
    if (peekContentPref("messages", "disappear", false) !== true) return null;
    const oldest = messages.length ? messages[messages.length - 1] : null;
    if (!oldest) return "24:00:00";
    return oldest.sender_id === me && !!oldest.disappear_after ? "24:00:00" : null;
  }

  async function toggleStar(m: DM) {
    if (!me || m.id.startsWith("local-")) return;
    const on = starredIds.includes(m.id);
    setStarredIds((cur) => (on ? cur.filter((x) => x !== m.id) : [...cur, m.id]));
    setSelectedMessage(null);
    const { error } = on
      ? await supabase.from("starred_messages").delete().eq("user_id", me).eq("message_id", m.id)
      : await supabase.from("starred_messages").insert({ user_id: me, message_id: m.id });
    if (error) {
      setStarredIds((cur) => (on ? [...cur, m.id] : cur.filter((x) => x !== m.id)));
      setToast("تعذّر تمييز الرسالة");
    } else setToast(on ? "اتشالت من المميزة" : "اتحطت في الرسائل المميزة");
  }

  async function copyMessage(m: DM) {
    await Clipboard.setStringAsync(m.body ?? "");
    setSelectedMessage(null);
    setToast("اتنسخ النص");
    playUiSound("done");
  }

  async function sendMessageReport(m: DM, reason: string) {
    if (!me) return;
    const { error } = await supabase.from("content_reports").insert({
      reporter_id: me,
      reported_user_id: m.sender_id,
      reason: `${reason} (ونسة: ${m.id})`,
      status: "open",
      kind: "user",
    });
    setToast(error ? "البلاغ ما اتبعتش، جرّب تاني" : "وصلنا بلاغك، شكرًا");
  }

  function reportMessage(m: DM) {
    setSelectedMessage(null);
    designedAlert("إبلاغ عن الرسالة", "اختار السبب:", [
      { text: "محتوى مسيء", onPress: () => void sendMessageReport(m, "محتوى مسيء") },
      { text: "رسائل مزعجة", onPress: () => void sendMessageReport(m, "رسائل مزعجة") },
      { text: "انتحال أو احتيال", onPress: () => void sendMessageReport(m, "انتحال أو احتيال") },
      { text: "إلغاء", style: "cancel" },
    ]);
  }

  /** كل خيارات الرسالة في شيت واحد */
  function messageSections(m: DM): SheetSection[] {
    const mine = m.sender_id === me;
    const saved = !!localState?.savedMessageIds.includes(m.id);
    const main: SheetItem[] = [
      { key: "reply", label: "رد", icon: "return-down-back-outline", onPress: () => { setSelectedMessage(null); setReplyTo(m); } },
    ];
    if (m.body?.trim()) {
      main.push({ key: "copy", label: "نسخ النص", icon: "copy-outline", onPress: () => void copyMessage(m) });
      main.push({
        key: "translate",
        label: translated[m.id] ? "إظهار الأصل" : "ترجمة",
        icon: "language-outline",
        hint: `لـ ${targetLangLabel()}`,
        onPress: () => { setSelectedMessage(null); void toggleTranslate(m); },
      });
    }
    if (mine && m.body?.trim() && !m.media_url && !m.media_type && !m.viewed_once && !m.pending) {
      main.push({ key: "edit", label: "تعديل الرسالة", icon: "create-outline", hint: "غيّر النص وهتظهر علامة «اتعدلت»", onPress: () => startEdit(m) });
    }
    main.push({ key: "pin", label: m.pinned ? "فك التثبيت" : "تثبيت", icon: "pin-outline", onPress: () => void togglePin(m) });
    main.push({ key: "save", label: saved ? "إلغاء الحفظ على الجهاز" : "حفظ على الجهاز", icon: "bookmark-outline", onPress: () => void saveMessageLocally(m) });
    main.push({ key: "star", label: starredIds.includes(m.id) ? tr("شيل التمييز") : tr("رسالة مميزة"), icon: starredIds.includes(m.id) ? "star" : "star-outline", onPress: () => void toggleStar(m) });
    main.push({ key: "forward", label: "تحويل", icon: "arrow-redo-outline", onPress: () => { setSelectedMessage(null); void openForward(m); } });
    if (m.media_type?.startsWith("image") && !m.viewed_once) {
      main.push({ key: "stamp", label: "اختم الصورة", icon: "ribbon-outline", onPress: () => { setSelectedMessage(null); void stampFromMessage(m); } });
    }
    main.push({
      key: "info",
      label: "معلومات الرسالة",
      icon: "information-circle-outline",
      hint: "وقت الإرسال والتسليم والقراءة",
      onPress: () => { setSelectedMessage(null); setReceiptMessage(m); },
    });

    const danger: SheetItem[] = [
      { key: "delete-me", label: "حذف عندي", icon: "eye-off-outline", hint: "من الجهاز ده بس", danger: true, onPress: () => void deleteForMe(m) },
    ];
    if (mine) {
      danger.push({
        key: "delete-all",
        label: "حذف للجميع",
        icon: "trash-outline",
        danger: true,
        onPress: () => designedAlert("حذف للجميع", "تحذف الرسالة نهائيًا من المحادثة؟", [
          { text: "إلغاء", style: "cancel" },
          { text: "حذف", style: "destructive", onPress: () => void deleteForEveryone(m) },
        ]),
      });
    } else {
      danger.push({ key: "report", label: "إبلاغ عن الرسالة", icon: "flag-outline", danger: true, onPress: () => reportMessage(m) });
    }

    return [
      { key: "main", items: main },
      { key: "danger", title: "خيارات تانية", items: danger },
    ];
  }

  async function sendFromBag(payload: BagPayload): Promise<void> {
    if (!me || sending) return;
    if (payload.kind === "scheduled") {
      if (!payload.scheduledAt) throw new Error("حدد موعد الإرسال الأول");
      const queued: ScheduledMessage = {
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        recipientId: peerId,
        body: payload.body,
        mediaType: null,
        mediaUrl: null,
        scheduledAt: payload.scheduledAt,
        disappearAfter: null,
      };
      await updateLocal((state) => ({ ...state, scheduledMessages: [...state.scheduledMessages, queued] }));
      setToast(`اتحفظت على الجهاز للإرسال ${fmtDate(payload.scheduledAt)} ${fmtTime(payload.scheduledAt)}`);
      return;
    }
    setSending(true);
    try {
      let body = payload.body;
      let mediaType: string | null = payload.kind === "temporary" || payload.kind === "translate" ? null : payload.kind;
      let mediaUrl: string | null = null;

      if (payload.media) {
        mediaUrl = await uploadDmMedia(me, payload.media);
        const mime = payload.media.mime.toLowerCase();
        mediaType = mime.startsWith("image") ? mime : mime.startsWith("video") ? "video" : mime.startsWith("audio") ? "audio" : payload.kind;
        if (!body) body = payload.media.mime.startsWith("image") ? "صورة" : "مرفق";
      } else if (payload.location) {
        body = payload.body || `📍 ${payload.location.latitude.toFixed(4)}, ${payload.location.longitude.toFixed(4)}`;
        mediaType = "location";
      } else if (payload.contact) {
        body = payload.body || `👤 ${payload.contact.name}${payload.contact.phone ? ` · ${payload.contact.phone}` : ""}`;
        mediaType = "contact";
      } else if (payload.poll) {
        body = `📊 ${payload.poll.question}\n${payload.poll.options.map((o) => `· ${o}`).join("\n")}`;
        mediaType = "poll";
      }

      const { error } = await sendDm({
        sender_id: me,
        recipient_id: peerId,
        body,
        media_type: mediaType,
        media_url: mediaUrl,
        viewed_once: payload.onceView ?? false,
        view_seconds: payload.onceView ? payload.onceSeconds ?? 15 : null,
        disappear_after: payload.disappearAfter ?? defaultDisappear(),
        reply_to: replyTo?.id ?? null,
      });
      if (error) throw new Error(error.message);
      setReplyTo(null);
      void load();
      setToast("اتبعتت الرسالة");
    } catch (e) {
      console.warn("bag send failed", e);
      setBagOpen(true);
      throw e;
    } finally {
      setSending(false);
    }
  }

  async function playStampSoundFor(imagePath: string) {
    try {
      const { data } = await supabase.from("stamps").select("sound_url").eq("image_url", imagePath).not("sound_url", "is", null).limit(1).maybeSingle();
      const sp = (data as { sound_url?: string } | null)?.sound_url;
      if (!sp) return;
      const url = await signedMediaUrl(sp, 600);
      if (!url) return;
      const pl = createAudioPlayer({ uri: url });
      pl.play();
      setTimeout(() => { try { pl.remove(); } catch { /* */ } }, 4000);
    } catch { /* الصوت اختياري */ }
  }

  async function stampFromMessage(m: DM) {
    const uri = mediaUrls[m.id];
    if (!uri || !me) { setToast("الصورة لسه بتتحمّل، جرّب تاني"); return; }
    try {
      const path = await uploadMedia(me, { uri, name: `stamp-${wallClockMs()}.jpg`, mime: "image/jpeg", kind: "stamp" as never });
      const { error } = await supabase.from("stamps").insert({ owner_id: me, name: "ختم من ونستك", image_url: path, pack: "mine", is_public: false });
      if (error) throw error;
      setToast("اتحفظ في «أختامي» (غيّر الاسم من صفحة الأختام)");
    } catch {
      setToast("تعذّر عمل الختم");
    }
  }

  async function viewOnce(m: DM) {
    if (!m.viewed_once || m.viewed_at || m.sender_id === me) return;
    const viewedAt = new Date().toISOString();
    const { claimed, error } = await dmClaimViewed(m.id, peerId as string, viewedAt);
    const data = claimed ? [{ id: m.id }] : [];
    if (error) {
      setToast(`تعذّر فتح الرسالة: ${error.message}`);
      return;
    }
    if (!data?.length) {
      setToast("الرسالة دي اتفتحت بالفعل على جهاز تاني");
      setMessages((current) => current.map((item) => item.id === m.id ? { ...item, viewed_at: viewedAt } : item));
      return;
    }
    setMessages((current) => current.map((item) => item.id === m.id ? { ...item, viewed_at: viewedAt } : item));
    setOnceMessage(m);
  }


  // Resolve signed URLs for media messages (private chat-media bucket).
  useEffect(() => {
    let active = true;
    (async () => {
      for (const m of messages) {
        if (!m.media_url) continue;
        if (m.viewed_once && m.viewed_at && m.sender_id !== me) continue;
        if (mediaUrls[m.id]) continue;
        if (/^https?:\/\//i.test(m.media_url)) {
          if (active) setMediaUrls((prev) => ({ ...prev, [m.id]: m.media_url! }));
          continue;
        }
        const ref = parseMediaRef(m.media_url);
        const { data, error } = await supabase.storage.from(ref.bucket).createSignedUrl(ref.path, 1800);
        if (error) {
          setToast(`تعذّر فتح المرفق: ${error.message}`);
          continue;
        }
        if (data?.signedUrl && active) {
          setMediaUrls((prev) => ({ ...prev, [m.id]: data.signedUrl }));
        }
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, me]);

  async function downloadOnce(m: DM, signedUrl: string) {
    // التزنيل وقفله: محتوى «لمرة واحدة» ممنوع يتنزّل خارج التطبيق
    if (m.viewed_once) {
      setToast("الصورة لمرة واحدة — مش هتقدّر تزنّلها");
      return;
    }
    try {
      const res = await fetch(signedUrl);
      const blob = await res.blob();
      if (typeof window !== "undefined" && "createObjectURL" in window) {
        const objUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = objUrl;
        a.download = `wanas-${m.id}.jpg`;
        a.click();
        URL.revokeObjectURL(objUrl);
        setToast("اتزنّل");
      } else {
        setToast("التزنيل متاح من المتصفح");
      }
    } catch {
      setToast("حصلت مشكلة، جرّب تاني");
    }
  }

  const nowTs = now();
  const pinned = messages.filter((m) => m.pinned);

  /** حالة الإرسال: بيتبعت / اتبعتت / اتسلمت / اتقرأت / اتسمعت */
  function renderStatus(m: DM, tone: string) {
    if (m.sender_id !== me) return null;
    if (m.pending) {
      return (
        <View style={styles.statusRow} accessibilityLabel="بتتبعت">
          <Ionicons name="time-outline" size={12} color={tone} />
          <Text style={[styles.statusText, { color: tone }]}>بيتبعت…</Text>
        </View>
      );
    }
    const played = m.media_type === "audio" && !!m.played_at;
    const read = !!m.read_at;
    const delivered = !!m.delivered_at;
    // زي واتس: علامة واحدة = اتبعتت، علامتين رمادي = اتسلمت، علامتين بلون = اتقرأت.
    const icon: keyof typeof Ionicons.glyphMap = played ? "headset-outline" : read || delivered ? "checkmark-done" : "checkmark";
    const label = played ? "اتسمعت" : read ? "اتقرأت" : delivered ? "اتسلمت" : "اتبعتت";
    const tint = read || played ? colors.blue : tone;
    return (
      <Pressable
        onPress={() => setReceiptMessage(m)}
        hitSlop={8}
        style={[styles.statusRow, { opacity: read || played ? 1 : 0.8 }]}
        accessibilityRole="button"
        accessibilityLabel={`حالة الرسالة: ${label}`}
      >
        <Ionicons name={icon} size={13} color={tint} />
      </Pressable>
    );
  }

  function renderMessage(m: DM, grouped = false) {
    const mine = m.sender_id === me;
    const locked = m.unlock_at && new Date(m.unlock_at).getTime() > nowTs;
    const vanished = m.disappear_after && new Date(m.created_at).getTime() + parseInterval(m.disappear_after) < nowTs;
    const hiddenOnce = m.viewed_once && m.viewed_at && m.sender_id !== me;
    const darkUi = colorScheme !== "light";
    const bodyColor = mine ? chatTheme.bubbleOutText : chatTheme.bubbleInText;
    const firstUrl = m.body && m.media_type !== "audio" && m.media_type !== "file" ? (m.body.match(new RegExp(URL_RE.source, "i"))?.[0] ?? null) : null;
    const inlineMeta = !!m.body && !m.media_url && !m.media_type && !firstUrl && !m.reaction && !translated[m.id] && !m.disappear_after && !m.viewed_once && !m.pinned && !locked && !starredIds.includes(m.id);
    const bodyLtr = !/[\u0590-\u08FF]/.test(m.body ?? "");
    const urlHost = firstUrl ? firstUrl.replace(/^(https?:\/\/|www\.)/i, "").split(/[/?#]/)[0] : "";
    const replyTargetId = m.reply_to;

    if (vanished || localState?.hiddenMessageIds.includes(m.id)) return null;

    // رد بالسحب: اسحب الرسالة أفقيًا (٦٠px+) فيتحدد الرد عليها
    const swipe = PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_e, g) => {
        if (Math.abs(g.dx) > 60) {
          if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => undefined);
          setReplyTo(m);
        }
      },
    });
    return (
      <View {...swipe.panHandlers} style={[styles.bubbleRow, mine ? styles.rowMine : styles.rowTheirs]}>
        {/* التحويل موجود في قايمة الضغطة الطويلة؛ السهم الجانبي كان بيزحم كل فقاعة */}
        <Pressable
          onPress={(event) => onMessageTap(m, event.nativeEvent.timestamp)}
          onLongPress={() => {
            if (tapTimer.current) clearTimeout(tapTimer.current);
            tapTimer.current = null;
            if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
            if (!m.pending) setSelectedMessage(m);
          }}
          delayLongPress={330}
          style={[styles.bubble, mine ? colorScheme === "light" ? styles.bubbleMineLight : styles.bubbleMineDark : colorScheme === "light" ? styles.bubbleTheirsLight : styles.bubbleTheirsDark, grouped ? styles.bubbleGrouped : null, highlightId === m.id ? styles.bubbleHighlight : null, { backgroundColor: mine ? chatTheme.bubbleOut : chatTheme.bubbleIn, borderColor: mine ? chatTheme.bubbleOut : chatTheme.border }]}
        >
          {darkUi && <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: "48%", backgroundColor: mine ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.018)" }} />}
          {darkUi && <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: "22%", backgroundColor: mine ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.018)" }} />}
          {m.pinned && (
            <View style={styles.pinRow}>
              <Ionicons name="pin" size={11} color={bodyColor} />
              <Text style={[styles.pinLabel, { color: bodyColor }]}>رسالة مثبتة</Text>
            </View>
          )}
          {!!replyTargetId && (() => {
            const quoted = messageById.get(replyTargetId);
            return (
              <Pressable
                onPress={() => { if (quoted) jumpToMessage(quoted.id); }}
                style={[styles.quote, { backgroundColor: mine ? "rgba(0,0,0,0.10)" : darkUi ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)" }]}
                accessibilityRole="button"
                accessibilityLabel="الرسالة المردود عليها — اضغط للانتقال إليها"
              >
                <View style={[styles.quoteBar, { backgroundColor: bodyColor }]} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[styles.quoteName, { color: bodyColor }]}>
                    {quoted ? (quoted.sender_id === me ? "أنت" : peerLabel) : "رسالة"}
                  </Text>
                  <Text numberOfLines={2} style={[styles.quoteText, { color: bodyColor }]}>{messageSummary(quoted)}</Text>
                </View>
                <Ionicons name="return-down-back" size={13} color={bodyColor} />
              </Pressable>
            );
          })()}
          {locked && (
            <Text style={styles.timeKey}>بتتفتح {fmtDate(m.unlock_at)}</Text>
          )}
          {hiddenOnce ? (
            <Text style={styles.onceText}>لمرة واحدة — اتفتحت خلاص</Text>
          ) : m.viewed_once && !m.viewed_at && !mine ? (
            <Pressable onPress={() => viewOnce(m)}>
              <Text style={styles.onceText}>اضغط لتشوف (لمرة واحدة)</Text>
            </Pressable>
          ) : (
            <>
              {!!mediaUrls[m.id] && m.media_type === "sticker" && (
                <Pressable onPress={() => void playStampSoundFor(m.media_url as string)}>
                  <Image source={{ uri: mediaUrls[m.id] }} style={{ width: 110, height: 110 }} resizeMode="contain" />
                </Pressable>
              )}
              {!!mediaUrls[m.id] && m.media_type?.startsWith("image") && /giphy|media\d*\.giphy/.test(mediaUrls[m.id]) && (
                <Image source={{ uri: mediaUrls[m.id] }} style={{ width: 200, height: 150, borderRadius: 12 }} resizeMode="cover" />
              )}
              {!!mediaUrls[m.id] && m.media_type?.startsWith("image") && !/giphy/.test(mediaUrls[m.id]) && (m.sender_id === me || autoImages || manualImg[m.id] ? (
                <Image source={{ uri: mediaUrls[m.id] }} style={styles.media} resizeMode="cover" />
              ) : (
                <Pressable onPress={() => setManualImg((cur) => ({ ...cur, [m.id]: true }))} style={[styles.media, { alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: colors.surface2 }]} accessibilityRole="button" accessibilityLabel={tr("اضغط لتحميل الصورة")}>
                  <Ionicons name="image-outline" size={28} color={colors.muted} />
                  <Text style={{ color: colors.muted, fontSize: 12 }}>{tr("اضغط لتحميل الصورة")}</Text>
                </Pressable>
              ))}
              {!!mediaUrls[m.id] && m.media_type?.startsWith("video") && (
                <Pressable onPress={() => setPlaying(mediaUrls[m.id])} style={styles.videoCard}>
                  <Ionicons name="play-circle" size={34} color={colors.goldText} />
                  <Text style={styles.videoLabel}>لقطة — اضغط للتشغيل</Text>
                </Pressable>
              )}
              {m.media_type === "audio" && !!m.media_url && <VoiceNote path={m.media_url} label="رسالة صوتية" onGold={mine && darkUi} onPlayed={() => {
                if (m.recipient_id !== me || m.played_at) return;
                const at = new Date().toISOString();
                setMessages((cur) => cur.map((x) => (x.id === m.id ? { ...x, played_at: at } : x)));
                void dmUpdate(m.id, peerId as string, { played_at: at }).then(() => undefined, () => undefined);
              }} />}
              {m.media_type === "file" && !!mediaUrls[m.id] && (
                <Pressable style={styles.fileLink} onPress={() => void Linking.openURL(mediaUrls[m.id])}>
                  <Ionicons name="document-text-outline" size={22} color={colors.goldText} />
                  <Text style={styles.body}>افتح الملف المرفق</Text>
                </Pressable>
              )}
              {m.media_type === "location" && (
                <Pressable onPress={() => {
                  const coordinates = m.body?.match(/(-?\d+(?:\.\d+)?)[,، ]+(-?\d+(?:\.\d+)?)/);
                  if (coordinates) void Linking.openURL(`https://maps.google.com/?q=${coordinates[1]},${coordinates[2]}`);
                }}>
                  <Text style={styles.body}>افتح الموقع المرسل</Text>
                </Pressable>
              )}
              {!!m.body && (/* i18n-ignore: مقارنة بجسم رسالة محفوظ */ m.body.startsWith("رنّة فايتة") || m.body.startsWith("📞 رنّة فايتة")) && !m.media_url && <Pressable onPress={() => router.push({ pathname: "/call/[id]", params: { id: peerId, name: name ?? "", mode: m.body?.includes("وش لوش") ? "video" : "audio" } })}><Text style={{ color: colors.goldText, fontSize: 12, textAlign: "right", marginTop: 4 }}>رنّ تاني</Text></Pressable>}
              {!!m.body?.startsWith(FWD_MARK) && <View style={styles.fwdLabel}><Ionicons name="arrow-redo-outline" size={12} color={bodyColor} /><Text style={[styles.fwdLabelText, { color: bodyColor }]}>{tr("تم التوجيه")}</Text></View>}
              {!!m.body && !(m.body.startsWith(FWD_MARK) && m.body.slice(FWD_MARK.length) === FWD_EMPTY) && m.media_type !== "audio" && m.media_type !== "file" && <IText style={[styles.body, { writingDirection: /[\u0590-\u08FF]/.test(m.body ?? "") ? "rtl" : "ltr", color: bodyColor }]}>{linkify(m.body.startsWith(FWD_MARK) ? m.body.slice(FWD_MARK.length) : m.body, mine ? { color: "#3A2A00" } : undefined)}{inlineMeta ? <Text style={{ color: "transparent" }}>{"\u00A0".repeat((mine ? 22 : 12) + (m.edited_at ? 9 : 0))}</Text> : null}</IText>}
              {!!firstUrl && (
                <Pressable onPress={() => openAnyLink(firstUrl)} style={styles.linkCard} accessibilityRole="link" accessibilityLabel="فتح الرابط">
                  <View style={styles.linkPrev}>
                    <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#3A2E10" }} />
                    <Ionicons name="link-outline" size={20} color="#F2C85B" />
                    <View style={styles.linkChip}><Text numberOfLines={1} style={styles.linkChipTx}>{urlHost}</Text></View>
                  </View>
                  <View style={styles.linkRow}>
                    <View style={styles.linkOpen}><Ionicons name="open-outline" size={16} color="#F2C85B" /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.linkTitle}>فتح الرابط</Text>
                      <Text style={styles.linkSub}>اضغط للفتح</Text>
                    </View>
                  </View>
                </Pressable>
              )}
              {!!translated[m.id] && <IText style={styles.translated}>🌐 {translated[m.id]}</IText>}
              {(!!translated[m.id] || translating === m.id) && (
                <Pressable onPress={() => toggleTranslate(m)} hitSlop={8} style={styles.translateBtn}>
                  <Text style={styles.translateText}>
                    {translating === m.id ? "بينقّل…" : translated[m.id] ? "الأصل" : `ترجم لـ ${targetLangLabel()}`}
                  </Text>
                </Pressable>
              )}
              {!!mediaUrls[m.id] && mine && (
                <Pressable onPress={() => downloadOnce(m, mediaUrls[m.id])} style={styles.lockBtn}>
                  <Ionicons name="download" size={14} color={colors.ink} />
                  <Text style={styles.lockText}>تزنيل</Text>
                </Pressable>
              )}
            </>
          )}
          {!!m.reaction && (() => {
            const info = reactionOf(m.reaction);
            const tint = info?.color ?? "#F2C85B";
            return (
              <Pressable
                onPress={() => setSelectedMessage(m)}
                style={[styles.reactionChip, { backgroundColor: `${tint}26`, borderColor: `${tint}80` }]}
                accessibilityRole="button"
                accessibilityLabel={`تفاعل: ${info?.type ?? m.reaction}`}
              >
                <IText style={styles.reactionEmoji}>{info?.emoji ?? m.reaction}</IText>
                <Text numberOfLines={1} style={[styles.reactionName, { color: tint }]}>{info?.type ?? ""}</Text>
              </Pressable>
            );
          })()}
          {m.disappear_after && <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 4 }}><Ionicons name="timer-outline" size={12} color={bodyColor} /><Text style={[styles.expiryTag, { color: bodyColor, opacity: 0.7 }]}>رسالة مؤقتة</Text></View>}
          <View style={[styles.metaRow, inlineMeta && (bodyLtr ? styles.metaInlineR : styles.metaInline)]}>
            {starredIds.includes(m.id) && <Ionicons name="star" size={11} color={bodyColor} />}
            {!!m.edited_at && <Text style={[styles.time, { color: bodyColor }]}>اتعدلت</Text>}
            <Text style={[styles.time, { color: bodyColor }]}>{fmtTime(m.created_at)}</Text>
            {renderStatus(m, bodyColor)}
          </View>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={[styles.screen, meta.tint ? { backgroundColor: `${meta.tint}1F` } : null]}
      onLayout={onRootLayout}
    >
      {colorScheme !== "light" && <ChatWallpaper />}
      {chatUnlock.element}
      <SafeAreaView
        style={styles.safeRoot}
        edges={kbHeight > 0 ? ["top"] : ["top", "bottom"]}
      >
      {/* الرفع بيتطبق على View عادي جوه الـSafeAreaView:
          SafeAreaView بتحسب الـpadding بتاعها native وبتلغي أي paddingBottom جاي من الستايل،
          فكان الرفع بيتحسب (lift=351 في الشارة) وما بيتطبقش بصريًا. نفس بنية شاشة المساعد. */}
      <View style={[styles.safeRoot, jsLift > 0 ? { paddingBottom: jsLift } : null]}>
      <ScreenGuard peerId={peerId} />
      <Stack.Screen
        options={{ presentation: "fullScreenModal", headerShown: false }}
      />
      {/* Top bar */}
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Ionicons name="arrow-forward" size={26} color={colors.text} />
        </Pressable>
        <Pressable onPress={() => router.push({ pathname: "/user/[id]", params: { id: peerId } })} accessibilityRole="button" accessibilityLabel="عرض الملف الشخصي" hitSlop={6}>
          <Avatar initial={(name ?? "؟").replace(/^@/, "")[0] ?? "؟"} color={colors.surface3} size={40} userId={peerId} />
        </Pressable>
        <Pressable
          style={{ flex: 1 }}
          onPress={() => router.push({ pathname: "/user/[id]", params: { id: peerId } })}
          accessibilityRole="button" accessibilityLabel="عرض الملف الشخصي"
        >
          <Text style={styles.peerName} numberOfLines={1}>{meta.nickname || (name ?? "").replace(/^@/, "") || "الونسة"}</Text>
          {reqState === "none" ? <Text style={[styles.presence, { color: typing || online ? colors.green : colors.muted }]}>{typing ? "يكتب الآن" : online ? "متصل دلوقتي" : "غير متصل"}</Text> : <Text style={[styles.presence, { color: colors.muted }]}>طلب ونسة</Text>}
        </Pressable>
        <Pressable
          hitSlop={10}
          onPress={() => router.push({ pathname: "/call/[id]", params: { id: peerId, name: name ?? "", mode: "audio" } })}
        >
          <Ionicons name="call" size={22} color={colors.text} />
        </Pressable>
        <Pressable
          hitSlop={10}
          onPress={() => router.push({ pathname: "/call/[id]", params: { id: peerId, name: name ?? "", mode: "video" } })}
        >
          <Ionicons name="videocam" size={22} color={colors.text} />
        </Pressable>
        {process.env.EXPO_PUBLIC_KB_DEBUG === "1" && (
          <Pressable
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="kb mode"
            onPress={() => setKbLiftMode(kbMode === "js" ? "native" : kbMode === "native" ? "sticky" : "js")}
          >
            <Text style={{ color: colors.goldText, fontSize: 10, fontWeight: "700" }}>
              {kbMode === "js" ? "JS" : kbMode === "native" ? "NAT" : "STK"}
            </Text>
          </Pressable>
        )}
        <Pressable hitSlop={10} onPress={() => { setSearchOpen((v) => !v); setSearchQ(""); setSearchHit(null); }} accessibilityLabel="بحث جوه المحادثة">
          <Ionicons name="search" size={22} color={colors.text} />
        </Pressable>
        <Pressable
          hitSlop={10}
          onPress={() => router.push({ pathname: "/chat/info/[id]", params: { id: peerId, name: name ?? "" } })}
        >
          <Ionicons name="information-circle-outline" size={22} color={colors.text} />
        </Pressable>
        <Pressable hitSlop={10} onPress={() => router.push("/guide")} accessibilityRole="button" accessibilityLabel="القائمة">
          <Ionicons name="menu" size={22} color={colors.text} />
        </Pressable>
      </View>

      {searchOpen && (
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color={colors.muted} />
          <TextInput
            value={searchQ}
            onChangeText={setSearchQ}
            placeholder="ابحث في الرسايل"
            placeholderTextColor={colors.muted}
            style={styles.searchField}
            autoFocus
            returnKeyType="search"
          />
          <Text style={styles.searchCount}>{searchQ.trim() ? `${Math.max(1, searchMatches.findIndex((m) => m.id === searchHit) + 1)}/${searchMatches.length}` : ""}</Text>
          <Pressable onPress={() => stepSearch(1)} hitSlop={8} accessibilityLabel="النتيجة اللي قبل"><Ionicons name="chevron-up" size={18} color={colors.text} /></Pressable>
          <Pressable onPress={() => stepSearch(-1)} hitSlop={8} accessibilityLabel="النتيجة اللي بعد"><Ionicons name="chevron-down" size={18} color={colors.text} /></Pressable>
          <Pressable onPress={() => { setSearchOpen(false); setSearchQ(""); setSearchHit(null); }} hitSlop={8} accessibilityLabel="اقفل البحث"><Ionicons name="close" size={18} color={colors.muted} /></Pressable>
        </View>
      )}

      {/* Pinned message strip */}
      {reqState === "waiting" && (
        <View style={{ backgroundColor: colors.surface2, paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 0.5, borderBottomColor: colors.border }}>
          <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", fontFamily: "Cairo_600SemiBold" }}>في انتظار القبول. رسائلك هتظهر عنده في «طلبات الونسة» لحد ما يقبل.</Text>
        </View>
      )}
      {reqState === "incoming" && (
        <View style={{ backgroundColor: colors.surface2, padding: 12, gap: 10, borderBottomWidth: 0.5, borderBottomColor: colors.border }}>
          <Text style={{ color: colors.text, fontSize: 14, textAlign: "center", fontFamily: "Cairo_700Bold" }}>الشخص ده مش في أصدقائك. تقبل الونسة معاه؟</Text>
          <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center", fontFamily: "Cairo_400Regular" }}>مش هيشوف إنك قريت ولا إنك بتكتب لحد ما تقبل.</Text>
          <View style={{ flexDirection: "row-reverse", gap: 8 }}>
            <Pressable accessibilityRole="button" style={{ flex: 1.3, minHeight: 44, borderRadius: 12, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" }} onPress={() => void answerReq(true)}><Text style={{ color: "#1a1a1a", fontFamily: "Cairo_700Bold" }}>قبول</Text></Pressable>
            <Pressable accessibilityRole="button" style={{ flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.surface3, alignItems: "center", justifyContent: "center" }} onPress={() => designedAlert("حذف الطلب؟", "هيتشال الطلب ومحادثته.", [{ text: "إلغاء", style: "cancel" }, { text: "حذف", style: "destructive", onPress: () => void answerReq(false) }])}><Text style={{ color: colors.text, fontFamily: "Cairo_700Bold" }}>حذف</Text></Pressable>
            <Pressable accessibilityRole="button" style={{ flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.surface3, alignItems: "center", justifyContent: "center" }} onPress={() => designedAlert("حظر الشخص ده؟", "مش هيقدر يبعتلك تاني.", [{ text: "إلغاء", style: "cancel" }, { text: "حظر", style: "destructive", onPress: () => void blockPeerFromRequest() }])}><Text style={{ color: colors.text, fontFamily: "Cairo_700Bold" }}>حظر</Text></Pressable>
            <Pressable accessibilityRole="button" style={{ flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.surface3, alignItems: "center", justifyContent: "center" }} onPress={() => designedAlert("إبلاغ عن الشخص ده", "اختار السبب:", [{ text: "رسائل مزعجة", onPress: () => void reportPeer("رسائل مزعجة") }, { text: "محتوى مسيء", onPress: () => void reportPeer("محتوى مسيء") }, { text: "انتحال أو احتيال", onPress: () => void reportPeer("انتحال أو احتيال") }, { text: "إلغاء", style: "cancel" }])}><Text style={{ color: colors.text, fontFamily: "Cairo_700Bold" }}>إبلاغ</Text></Pressable>
          </View>
        </View>
      )}
      {pinned.length > 0 && (
        <Pressable
          style={styles.pinnedStrip}
          onPress={() => jumpToMessage(pinned[0].id)}
          accessibilityRole="button"
          accessibilityLabel="اذهب للرسالة المثبتة"
        >
          <View style={styles.pinnedIcon}><Ionicons name="pin" size={13} color={colors.goldText} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.pinnedLabel}>رسالة مثبتة{pinned.length > 1 ? ` · ${pinned.length}` : ""}</Text>
            <Text numberOfLines={1} style={styles.pinnedText}>{messageSummary(pinned[0])}</Text>
          </View>
          <Pressable onPress={() => void togglePin(pinned[0])} hitSlop={10} accessibilityRole="button" accessibilityLabel="فك التثبيت">
            <Ionicons name="close-circle" size={19} color={colors.muted} />
          </Pressable>
        </Pressable>
      )}

      {loading ? (
        <View style={{ padding: 16, gap: 12 }}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <View key={i} style={{ alignItems: i % 2 ? "flex-start" : "flex-end" }}>
              <SkeletonBox width={i % 3 === 0 ? "62%" : "44%"} height={38} radius={14} />
            </View>
          ))}
        </View>
      ) : (
        <View style={{ flex: 1 }}>
        <ChatBackdrop theme={chatTheme} />
        <FlatList
          ref={listRef}
          data={listData}
          keyExtractor={(m) => m.id}
          initialNumToRender={16}
          maxToRenderPerBatch={10}
          windowSize={11}
          renderItem={({ item, index }) => {
            const older = messages[index + 1];
            const newer = messages[index - 1];
            const dayKey = (iso: string) => new Date(iso).toDateString();
            const newDay = !older || dayKey(older.created_at) !== dayKey(item.created_at);
            const sameAsOlder = !!older && !newDay && older.sender_id === item.sender_id && new Date(item.created_at).getTime() - new Date(older.created_at).getTime() < 5 * 60000;
            const sameAsNewer = !!newer && dayKey(newer.created_at) === dayKey(item.created_at) && newer.sender_id === item.sender_id && new Date(newer.created_at).getTime() - new Date(item.created_at).getTime() < 5 * 60000;
            return (
              <View style={{ marginTop: sameAsOlder ? 0 : 8, borderWidth: item.id === searchHit ? 2 : 0, borderColor: colors.purple, borderRadius: 14 }}>
                {newDay ? <DaySeparator iso={item.created_at} /> : null}
                {renderMessage(item, sameAsNewer)}
              </View>
            );
          }}
          inverted
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={searchOpen && searchQ.trim() ? <Text style={styles.searchEmpty}>مفيش رسالة فيها الكلمة دي</Text> : null}
          contentContainerStyle={{ padding: 16, gap: 3 }}
          onScrollToIndexFailed={(info) => {
            listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
            setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.5 }), 140);
          }}
        />
        </View>
      )}

      {editing && (
        <View style={styles.replyPreview}>
          <View style={styles.replyPreviewBar} />
          <Ionicons name="create-outline" size={18} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.replyPreviewName}>تعديل الرسالة</Text>
            <Text numberOfLines={1} style={styles.replyPreviewText}>{messageSummary(editing)}</Text>
          </View>
          <Pressable onPress={() => { setEditing(null); setDraft(""); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="إلغاء التعديل">
            <Ionicons name="close-circle" size={22} color={colors.muted} />
          </Pressable>
        </View>
      )}

      {/* Reply preview */}
      {replyTo && (
        <View style={styles.replyPreview}>
          <View style={styles.replyPreviewBar} />
          <View style={{ flex: 1 }}>
            <Text style={styles.replyPreviewName}>{replyTo.sender_id === me ? "الرد على رسالتك" : `الرد على ${peerLabel}`}</Text>
            <Text numberOfLines={1} style={styles.replyPreviewText}>{messageSummary(replyTo)}</Text>
          </View>
          <Pressable onPress={() => setReplyTo(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="إلغاء الرد">
            <Ionicons name="close-circle" size={22} color={colors.muted} />
          </Pressable>
        </View>
      )}

      {!!mentionList.length && (
        <View style={styles.mentionBox}>
          {mentionList.map((u) => (
            <Pressable key={u.id} style={styles.mentionRow} onPress={() => mentionSomeone(u)}>
              <Text style={styles.mentionName}>{u.display_name ?? u.username}</Text>
              <Text style={styles.mentionHandle}>@{u.username}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {/* Composer */}
      {recording && (
        <View style={styles.recordBanner}>
          <Text style={styles.recordText}>{cancelRecording ? "سيب عشان تلغي" : "جاري تسجيل الرسالة"} · {Math.floor((recorderState.durationMillis ?? 0) / 1000)} ث</Text>
          <Text style={styles.recordHint}>اسحب يمين للإلغاء</Text>
        </View>
      )}
      {trayOpen ? (
        <>
        <View style={styles.attachGrid}>
          {([
            { k: "image", label: "الصور", icon: "image-outline" },
            { k: "video", label: "الفيديو", icon: "videocam-outline" },
            { k: "file", label: "الملفات", icon: "document-outline" },
            { k: "location", label: "الموقع", icon: "location-outline" },
            { k: "contact", label: "جهة اتصال", icon: "person-outline" },
            { k: "camera", label: "الكاميرا", icon: "camera-outline" },
          ] as const).map((tile) => (
            <Pressable
              key={tile.k}
              style={[styles.attachTile, { backgroundColor: chatTheme.surface2, borderColor: chatTheme.border }]}
              onPress={() => { setTrayOpen(false); setBagKind(tile.k); setBagOpen(true); }}
              accessibilityRole="button"
              accessibilityLabel={tile.label}
            >
              <Ionicons name={tile.icon} size={20} color={chatTheme.accent} />
              <Text style={[styles.attachLabel, { color: chatTheme.text }]}>{tile.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.trayRow}>
          <Pressable style={styles.trayBtn} onPress={() => { setTrayOpen(false); setBagOpen(true); }}><Ionicons name="bag-handle-outline" size={18} color={colors.goldText} /><Text style={styles.trayTx}>الشنطة</Text></Pressable>
          <Pressable style={styles.trayBtn} onPress={() => { setTrayOpen(false); setGifOpen(true); }} accessibilityLabel="GIF"><Text style={styles.gifLabel}>GIF</Text></Pressable>
          <Pressable style={styles.trayBtn} onPress={() => { setTrayOpen(false); setEmojiOpen(true); }} accessibilityLabel="إيموجي"><Ionicons name="happy-outline" size={20} color={colors.goldText} /><Text style={styles.trayTx}>إيموجي</Text></Pressable>
          <Pressable style={styles.trayBtn} onPress={() => { setTrayOpen(false); setStickerOpen(true); }} accessibilityLabel="ستيكر"><Ionicons name="pricetag-outline" size={19} color={colors.goldText} /><Text style={styles.trayTx}>ستيكر</Text></Pressable>
        </View>
        </>
      ) : null}
      <KeyboardStickyView offset={{ closed: 0, opened: 0 }} enabled={kbMode === "sticky"}>
      <View ref={composerRef} style={[styles.composer, { backgroundColor: chatTheme.bg, borderTopColor: chatTheme.border }]}>
        <Pressable style={styles.bagBtn} onPress={() => setTrayOpen((v) => !v)} accessibilityLabel="المزيد" accessibilityState={{ expanded: trayOpen }}>
          <Ionicons name={trayOpen ? "close" : "add"} size={24} color={colors.goldText} />
        </Pressable>
        <TextInput
          value={draft}
          onFocus={reportZeroKb}
          onBlur={() => reportKeyboardSnapshot("closed")}
          onChangeText={(t) => {
            setDraft(t);
            if (!localState?.global.hideTyping && !meta.hideTyping && peekContentPref("messages", "typing", true) !== false) {
              if (reqStateRef.current === "none") void liveChannel.current?.send({ type: "broadcast", event: "typing", payload: { userId: me, typing: Boolean(t.trim()) } });
              if (reqStateRef.current === "none" && me) void typingChan.current?.send({ type: "broadcast", event: "typing", payload: { from: me, typing: Boolean(t.trim()) } });
              if (reqStateRef.current === "none" && me && peerId) sendTypingTo(peerId, me, Boolean(t.trim()));
            }
            const m = t.match(/@([\p{L}\p{N}_]{0,20})$/u);
            if (!m) {
              setMentionList([]);
              return;
            }
            const seq = ++mentionSeq;
            setTimeout(async () => {
              const { data } = await supabase.from("profiles").select("id, username, display_name").or(`username.ilike.${escapeLike(m[1])}%,display_name.ilike.${escapeLike(m[1])}%`).limit(5);
              if (seq !== mentionSeq) return;
              setMentionList((data ?? []) as { id: string; username: string; display_name: string | null }[]);
            }, 250);
          }}
          placeholder="اكتب ونستك… و @ لمنشن"
          placeholderTextColor={colors.muted}
          style={[styles.input, { borderColor: colorScheme === "light" ? "#000000" : "#FFD54A", backgroundColor: chatTheme.inputBg, color: chatTheme.text }]}
          multiline
        />
        {draft.trim() ? (
          <Pressable onPress={() => send()} disabled={sending} style={styles.sendBtn}>
            {sending ? <ActivityIndicator size="small" color={colors.ink} /> : <Ionicons name="send" size={20} color={colors.ink} />}
          </Pressable>
        ) : (
          <Pressable
            onPress={() => {
              // دوسة تبدأ التسجيل ودوسة تانية تبعته (زي واتساب) — مفيش خطوة «قفل المايك»
              if (recordingRef.current) void finishVoiceRecording();
              else void startVoiceRecording();
            }}
            disabled={sending}
            style={[styles.sendBtn, recording && styles.recordingBtn]}
            accessibilityLabel="اضغط مطولًا لتسجيل رسالة صوتية واسحب يمينًا للإلغاء"
          >
            {sending ? <ActivityIndicator size="small" color={colors.ink} /> : <Ionicons name={recording ? "radio-button-on" : "mic"} size={20} color={colors.ink} />}
          </Pressable>
        )}
      </View>
      </KeyboardStickyView>

      <StickerPicker visible={stickerOpen} onClose={() => setStickerOpen(false)} onPick={(st) => sendSticker(st.image_path)} />
      <GifPicker visible={gifOpen} onClose={() => setGifOpen(false)} onPick={(url) => void sendGif(url)} />
      <EmojiPicker visible={emojiOpen} onClose={() => setEmojiOpen(false)} onPick={(emoji) => setDraft((value) => value + emoji)} />
      {!!playing && (
        <ClipPlayer uri={playing} visible onClose={() => setPlaying(null)} label={name} />
      )}

      <AttachmentBag
        visible={bagOpen}
        initialKind={bagKind}
        onClose={() => { setBagOpen(false); setBagKind(null); }}
        onSend={sendFromBag}
        sending={sending}
      />

      <ActionSheet
        visible={!!selectedMessage}
        onClose={() => setSelectedMessage(null)}
        title="خيارات الرسالة"
        subtitle={selectedMessage ? messageSummary(selectedMessage) : null}
        pill={selectedMessage ? (selectedMessage.sender_id === me ? "رسالتك" : peerLabel) : null}
        sections={selectedMessage ? messageSections(selectedMessage) : []}
        extra={(() => {
          const m = selectedMessage;
          if (!m) return null;
          return (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.reactionStrip}>
              {reactions.map((reaction) => {
                const active = m.reaction === reaction.type;
                return (
                  <Pressable
                    key={reaction.type}
                    onPress={() => void react(m, active ? "" : reaction.type)}
                    style={[styles.reactionTile, active && { borderColor: reaction.color, backgroundColor: `${reaction.color}26` }]}
                    accessibilityRole="button"
                    accessibilityLabel={active ? `شيل تفاعل ${reaction.type}` : `تفاعل ${reaction.type}`}
                  >
                    <IText style={styles.reactionTileEmoji}>{reaction.emoji}</IText>
                    <Text numberOfLines={1} style={[styles.reactionTileName, active && { color: reaction.color }]}>{reaction.type}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          );
        })()}
      />

      <Modal visible={!!receiptMessage} transparent animationType="fade" onRequestClose={() => setReceiptMessage(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setReceiptMessage(null)}>
          <Pressable style={styles.receiptCard} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.sheetTitle}>معلومات الرسالة</Text>
            <Text style={styles.receiptSnippet} numberOfLines={2}>{messageSummary(receiptMessage)}</Text>
            <View style={styles.receiptRows}>
              <ReceiptRow icon="send-outline" label="اتبعتت" value={receiptMessage ? fmtTime(receiptMessage.created_at) : "—"} done />
              <ReceiptRow icon="checkmark-outline" label="اتسلمت" value={receiptMessage?.delivered_at ? fmtTime(receiptMessage.delivered_at) : "لسه ما اتسلمتش"} done={!!receiptMessage?.delivered_at} />
              <ReceiptRow icon="checkmark-done-outline" label="اتقرأت" value={receiptMessage?.read_at ? fmtTime(receiptMessage.read_at) : "لسه ما اتقريتش"} done={!!receiptMessage?.read_at} />
              {receiptMessage?.media_type === "audio" && (
                <ReceiptRow icon="headset-outline" label="اتسمعت" value={receiptMessage.played_at ? fmtTime(receiptMessage.played_at) : "لسه ما اتسمعتش"} done={!!receiptMessage.played_at} />
              )}
            </View>
            <Pressable style={styles.closeSheetBtn} onPress={() => setReceiptMessage(null)}><Text style={styles.closeSheetText}>تمام</Text></Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={!!onceMessage} transparent animationType="fade" onRequestClose={() => setOnceMessage(null)}>
        <View style={styles.onceBackdrop}>
          <View style={styles.onceCard}>
            <Text style={styles.sheetTitle}>رسالة لمرة واحدة · {onceLeft}ث</Text>
            {onceMessage?.media_type?.startsWith("image") && !!mediaUrls[onceMessage.id] && <Image source={{ uri: mediaUrls[onceMessage.id] }} style={styles.onceImage} resizeMode="contain" />}
            {onceMessage?.media_type?.startsWith("video") && <Pressable style={styles.onceOpenVideo} onPress={() => { setPlaying(mediaUrls[onceMessage.id]); setOnceMessage(null); }}><Ionicons name="play-circle" size={32} color={colors.ink} /><Text style={styles.onceOpenVideoText}>شغّل الفيديو</Text></Pressable>}
            {!!onceMessage?.body && onceMessage.media_type !== "audio" && <Text style={styles.onceBody}>{onceMessage.body}</Text>}
            {onceMessage?.media_type === "audio" && !!onceMessage.media_url && <VoiceNote path={onceMessage.media_url} label="رسالة صوتية لمرة واحدة" />}
            <Pressable style={styles.closeSheetBtn} onPress={() => setOnceMessage(null)}><Text style={styles.closeSheetText}>إغلاق</Text></Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={forwardOpen} transparent animationType="slide" onRequestClose={() => setForwardOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setForwardOpen(false)}>
          <Pressable style={[styles.forwardSheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]} onPress={(event) => event.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>تحويل إلى…</Text>
            <TextInput value={forwardSearch} onChangeText={setForwardSearch} placeholder="ابحث بالاسم أو @المستخدم" placeholderTextColor={colors.muted} style={styles.forwardSearch} />
            <ScrollView keyboardShouldPersistTaps="handled">
              {forwardUsers.filter((user) => `${user.display_name ?? ""} ${user.username}`.toLowerCase().includes(forwardSearch.toLowerCase())).map((user) => {
                const picked = forwardSel.includes(user.id);
                return (
                  <Pressable key={user.id} style={styles.forwardUser} onPress={() => setForwardSel((cur) => (cur.includes(user.id) ? cur.filter((x) => x !== user.id) : [...cur, user.id]))}>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={styles.actionText}>{user.display_name ?? user.username}</Text>
                      <Text style={styles.forwardHandle}>@{user.username}</Text>
                    </View>
                    <View style={[styles.forwardCheck, picked && styles.forwardCheckOn]}>{picked ? <Ionicons name="checkmark" size={15} color={colors.ink} /> : null}</View>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable disabled={!forwardSel.length} onPress={() => pendingForward && void forwardMessage(pendingForward, forwardSel)} style={[styles.forwardSend, !forwardSel.length && { opacity: 0.45 }]}>
              <Text style={styles.forwardSendText}>{forwardSel.length ? `${tr("ابعت")} (${forwardSel.length})` : tr("اختار محادثة أو أكتر")}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      </View>
      </SafeAreaView>
    </View>
  );
}

function now() {
  return new Date().getTime();
}
function parseInterval(v: string): number {
  if (v.includes("01:00:00") || v === "1 hour") return 3600_000;
  return 24 * 3600_000;
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("ar-EG-u-nu-latn", { hour: "2-digit", minute: "2-digit" });
}
function fmtDate(iso?: string | null) {
  return iso ? new Date(iso).toLocaleDateString("ar-EG-u-nu-latn") : "";
}

const styles = themedStyles(() => (StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  safeRoot: { flex: 1 },
  topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  searchBar: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.surface2, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  searchField: { flex: 1, color: colors.text, fontSize: 14, textAlign: "right", paddingVertical: 4 },
  searchCount: { color: colors.muted, fontSize: 12 },
  searchEmpty: { color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 30 },
  peerName: { color: colors.text, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 16, textAlign: "right" },
  presence: { color: colors.green, fontSize: 11 },
  pinnedStrip: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface2, paddingHorizontal: 14, paddingVertical: 9, borderLeftWidth: 3, borderLeftColor: colors.goldText },
  pinnedIcon: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.goldSoft, alignItems: "center", justifyContent: "center" },
  pinnedLabel: { color: colors.goldText, fontSize: 10, fontFamily: "Cairo_700Bold", textAlign: "right" },
  pinnedText: { color: colors.text, fontSize: 12, textAlign: "right" },
  bubbleRow: { flexDirection: "row", paddingHorizontal: 4 },
  rowMine: { justifyContent: "flex-start" },
  rowTheirs: { justifyContent: "flex-end" },
  bubble: { maxWidth: "72%", overflow: "hidden", borderRadius: 18, paddingHorizontal: 12, paddingTop: 7, paddingBottom: 5, gap: 2 },
  bubbleGrouped: { borderBottomLeftRadius: 18, borderBottomRightRadius: 18 },
  daySep: { alignSelf: "center", backgroundColor: colors.surface2, borderWidth: 1, borderColor: "rgba(242,200,91,0.3)", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4, marginVertical: 10 },
  daySepTx: { color: colors.muted, fontSize: 11, fontFamily: "Cairo_700Bold" },
  attachGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  attachTile: { width: "31%", minHeight: 64, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center", gap: 5 },
  attachLabel: { fontSize: 11.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  trayRow: { flexDirection: "row-reverse", gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 0.5, borderTopColor: colors.border, backgroundColor: colors.surface },
  trayBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 38, borderRadius: 19, backgroundColor: colors.surface2 },
  trayTx: { color: colors.text, fontSize: 12, fontFamily: "Cairo_700Bold" },
  bubbleMine: { backgroundColor: colors.gold, borderBottomRightRadius: 6 },
  bubbleTheirs: { backgroundColor: colors.surface2, borderBottomLeftRadius: 6 },
  bubbleMineLight: { backgroundColor: "#FFD54A", borderBottomRightRadius: 6 },
  bubbleMineDark: { backgroundColor: "#EBC24F", borderBottomRightRadius: 6, elevation: 3 },
  bubbleTheirsLight: { backgroundColor: "#FFFFFF", borderColor: "#000000", borderWidth: 1, borderBottomLeftRadius: 6 },
  bubbleTheirsDark: { backgroundColor: "#1C1C24", borderColor: "#2B2B35", borderWidth: 1, borderBottomLeftRadius: 6 },
  linkCard: { borderRadius: 14, overflow: "hidden", backgroundColor: "rgba(0,0,0,0.28)", borderWidth: 1, borderColor: "rgba(242,200,91,0.25)", marginTop: 4, minWidth: 170 },
  linkPrev: { height: 64, justifyContent: "space-between", padding: 8, alignItems: "flex-end" },
  linkChip: { alignSelf: "flex-start", maxWidth: "100%", backgroundColor: "rgba(0,0,0,0.65)", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 },
  linkChipTx: { color: "#fff", fontSize: 10.5, fontFamily: "Cairo_700Bold" },
  linkRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, padding: 8 },
  linkOpen: { width: 30, height: 30, borderRadius: 15, backgroundColor: "rgba(242,200,91,0.14)", alignItems: "center", justifyContent: "center" },
  linkTitle: { color: "#F5F5F7", fontSize: 12.5, fontFamily: "Cairo_700Bold", textAlign: "right" },
  linkSub: { color: "#9B9BA8", fontSize: 10.5, textAlign: "right" },
  body: { color: colors.text, fontSize: 16, textAlign: "right" },
  translated: { color: colors.goldText, fontSize: 12.5, marginTop: 4, lineHeight: 19 },
  translateBtn: { alignSelf: "flex-start", marginTop: 4 },
  translateText: { color: colors.muted, fontSize: 10.5 },
  timeKey: { color: colors.ink, fontSize: 11, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  onceText: { color: colors.ink, fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  pinRow: { flexDirection: "row-reverse", alignItems: "center", gap: 4 },
  pinLabel: { fontSize: 10, fontFamily: "Cairo_700Bold", opacity: 0.85, textAlign: "right" },
  quote: { flexDirection: "row-reverse", alignItems: "center", gap: 8, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6, marginBottom: 2 },
  quoteBar: { width: 3, borderRadius: 2, alignSelf: "stretch", opacity: 0.7 },
  quoteName: { fontSize: 11, fontFamily: "Cairo_700Bold", textAlign: "right" },
  quoteText: { fontSize: 12, opacity: 0.82, textAlign: "right", lineHeight: 17 },
  reactionChip: { flexDirection: "row-reverse", alignItems: "center", gap: 5, alignSelf: "flex-start", maxWidth: "100%", paddingHorizontal: 9, paddingVertical: 3, borderRadius: 12, borderWidth: 1, marginTop: 2 },
  reactionEmoji: { fontSize: 13 },
  reactionName: { fontSize: 10.5, fontFamily: "Cairo_700Bold", flexShrink: 1 },
  metaInline: { position: "absolute", bottom: 5, marginTop: 0, ...(I18nManager.isRTL ? { right: 10 } : { left: 10 }) },
  metaInlineR: { position: "absolute", bottom: 5, marginTop: 0, ...(I18nManager.isRTL ? { left: 10 } : { right: 10 }) },
  metaRow: { flexDirection: "row-reverse", gap: 5, alignItems: "center", alignSelf: "flex-start", marginTop: -1 },
  statusRow: { flexDirection: "row-reverse", alignItems: "center", gap: 3 },
  statusText: { fontSize: 10, fontFamily: "Cairo_600SemiBold" },
  time: { fontSize: 10, opacity: 0.65 },
  bubbleHighlight: { borderWidth: 2, borderColor: colors.goldText },
  fwdLabel: { flexDirection: "row-reverse", alignItems: "center", gap: 4, marginBottom: 3, opacity: 0.75 },
  fwdLabelText: { fontSize: 11, fontFamily: "Cairo_600SemiBold" },
  forwardBtn: { alignSelf: "center", paddingHorizontal: 7, paddingVertical: 9 },
  fileLink: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingVertical: 5 },
  expiryTag: { color: colors.muted, fontSize: 10, textAlign: "right" },
  replyPreview: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface2, paddingHorizontal: 14, paddingVertical: 9, borderTopWidth: 0.5, borderTopColor: colors.border },
  replyPreviewBar: { width: 3, alignSelf: "stretch", borderRadius: 2, backgroundColor: colors.goldText },
  replyPreviewName: { color: colors.goldText, fontSize: 11, fontFamily: "Cairo_700Bold", textAlign: "right" },
  replyPreviewText: { color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 1 },
  composer: { flexDirection: "row-reverse", alignItems: "center", gap: 8, padding: 12, borderTopWidth: 0.5, borderTopColor: colors.border },
  recordBanner: { flexDirection: "row-reverse", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.goldSoft },
  recordText: { color: colors.text, fontSize: 12, fontWeight: "700" },
  recordHint: { color: colors.red, fontSize: 11 },
  mentionBox: { backgroundColor: colors.surface, marginHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  mentionRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9 },
  mentionName: { color: colors.text, fontSize: 12.5, flex: 1, textAlign: "right" },
  mentionHandle: { color: colors.muted, fontSize: 11 },
  bagBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: "rgba(242,200,91,0.4)", backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, backgroundColor: colors.surface2, borderRadius: 22, borderWidth: 1.5, paddingHorizontal: 16, paddingVertical: 10, color: colors.text, textAlign: "right", maxHeight: 110 },
  gifLabel: { color: colors.goldText, fontWeight: "800", fontSize: 11 },
  recordingBtn: { backgroundColor: colors.red },
  media: { width: 220, height: 220, borderRadius: 14, marginBottom: 4 },
  videoCard: { width: 220, height: 130, borderRadius: 14, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center", gap: 4 },
  videoLabel: { color: "#fff", fontSize: 11 },
  lockBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, alignSelf: "flex-end", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: "rgba(0,0,0,0.12)" },
  lockText: { color: colors.ink, fontSize: 11, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.gold, elevation: 4, shadowColor: "#F2C85B", shadowOpacity: 0.5, shadowRadius: 8, alignItems: "center", justifyContent: "center" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  sheetHandle: { width: 42, height: 4, borderRadius: 4, backgroundColor: colors.muted, alignSelf: "center", marginBottom: 14 },
  sheetTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", textAlign: "center", marginBottom: 12 },
  actionText: { color: colors.text, fontSize: 13, textAlign: "right" },
  reactionStrip: { flexDirection: "row-reverse", gap: 8, paddingVertical: 4, paddingHorizontal: 2 },
  reactionTile: { alignItems: "center", justifyContent: "center", gap: 2, minWidth: 66, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2 },
  reactionTileEmoji: { fontSize: 22 },
  reactionTileName: { color: colors.muted, fontSize: 9.5, fontFamily: "Cairo_700Bold" },
  receiptCard: { backgroundColor: colors.surface, margin: 24, padding: 20, borderRadius: 24, borderWidth: 1, borderColor: colors.border, gap: 12 },
  receiptSnippet: { color: colors.muted, fontSize: 13, textAlign: "right", lineHeight: 19 },
  receiptRows: { gap: 8 },
  receiptRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  receiptIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  receiptIconDone: { backgroundColor: colors.goldSoft },
  receiptLabel: { color: colors.text, fontSize: 13, flex: 1, textAlign: "right" },
  receiptValue: { color: colors.muted, fontSize: 12 },
  closeSheetBtn: { backgroundColor: colors.gold, alignItems: "center", padding: 12, borderRadius: 999, marginTop: 8 },
  closeSheetText: { color: colors.ink, fontSize: 14, fontFamily: "Cairo_700Bold" },
  onceBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.88)", justifyContent: "center", padding: 22 },
  onceCard: { backgroundColor: colors.surface, padding: 18, borderRadius: 24, borderWidth: 1, borderColor: colors.border, gap: 12 },
  onceImage: { width: "100%", height: 320, borderRadius: 14, backgroundColor: colors.surface2 },
  onceBody: { color: colors.text, fontSize: 16, textAlign: "right", lineHeight: 24 },
  onceOpenVideo: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.gold, padding: 12, borderRadius: 14 },
  onceOpenVideoText: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  forwardSheet: { backgroundColor: colors.surface, maxHeight: "78%", borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 18 },
  forwardSearch: { color: colors.text, backgroundColor: colors.surface2, borderRadius: 12, padding: 12, textAlign: "right", marginBottom: 10 },
  forwardUser: { flexDirection: "row-reverse", justifyContent: "space-between", paddingVertical: 13, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  forwardCheck: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center", alignSelf: "center" },
  forwardCheckOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  forwardSend: { marginTop: 10, minHeight: 50, borderRadius: 999, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  forwardSendText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 15 },
  forwardHandle: { color: colors.muted, fontSize: 12 },
})));

/** المحادثة نفسها مقفولة بنفس قفل الونسة. */
export default function ChatScreen() {
  return (
    <MessageLockGate>
      <ChatScreenInner />
    </MessageLockGate>
  );
}
