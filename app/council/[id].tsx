import { peerPref, usePeerPref } from "@/lib/peer-prefs";
import { usePullRefresh } from "@/lib/pull-refresh";
import { wanasShareText, wanasWebLink, wanasAppLink } from "@/lib/links";
import { DrawnIcon } from "@/components/premium-ui";
import { IText, AppIcon } from "@/components/app-icon";
import { areFriends } from "@/lib/social";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TextInput, ActivityIndicator, Alert, Platform, Modal, Switch } from "react-native";
import { KeyboardAvoid } from "@/components/keyboard-avoid";
import { Pressable } from "@/components/sound-pressable";
import * as Clipboard from "expo-clipboard";
import * as ExpoLinking from "expo-linking";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Avatar } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { escapeLike } from "@/lib/dm-errors";
import { supabase } from "@/lib/supabase";

import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { startActiveCall } from "@/lib/active-call";
import { usePresence } from "@/lib/room-presence";
import { SpeakingRing } from "@/components/speaking-ring";
import { inviteToRoom, askQuestion, voteQuestion, pickQuestion, finishQuestion, markHighlight, listQuestions, type MajlisQuestion, listPolls, createPoll, votePoll, closePoll, listJoinRequests, decideJoin, type MajlisPoll, type MajlisJoinRequest } from "@/lib/councils";
import { friendlyError } from "@/lib/error-text";
type Room = {
  id: string;
  host_id: string;
  title: string;
  topic: string | null;
  description: string | null;
  kind: string;
  status: string;
  speak_policy: string;
  is_live: boolean;
  is_recorded: boolean;
  speaker_slots: number | null;
  visibility?: string | null;
  settings?: Partial<RoomSettings> | null;
  created_at?: string | null;
  scheduled_at?: string | null;
  ended_at?: string | null;
};

/** إعدادات الغرفة (تتخزن في majlis_rooms.settings) */
export type RoomSettings = {
  handPolicy: "all" | "followers" | "friends" | "none";
  autoAccept: boolean;
  reactions: boolean;
  comments: "open" | "speakers" | "closed";
  maxAttendees: number; // 0 = بدون حد
  locked: boolean;
  tags: string[];
  /** مدة كرسي الكلام بالدقايق للمتحدث (0 = بدون حد) */
  speakerLimit: number;
  /** Q&A mode */
  qa?: boolean;
  /** who may join: all | followers */
  joinPolicy?: "all" | "followers";
  /** قواعد المجلس المكتوبة (بتظهر مثبتة لو pinRules) */
  rules?: string;
  /** تثبيت القواعد أعلى المجلس */
  pinRules?: boolean;
  /** كل طلب انضمام يستنى موافقة المضيف */
  approveJoin?: boolean;
  /** السماح بالاستطلاعات */
  allowPolls?: boolean;
};
const DEFAULT_SETTINGS: RoomSettings = { handPolicy: "all", autoAccept: false, reactions: true, comments: "open", maxAttendees: 0, locked: false, speakerLimit: 0, tags: [] };

type Member = { user_id: string; role: string; left_at: string | null; hand_raised_at?: string | null; invited_to_speak?: boolean; muted_by_mod?: boolean };
type Msg = {
  id: string;
  sender_id: string;
  body: string;
  pinned: boolean;
  applause_count: number;
  is_summary: boolean;
  created_at: string;
};
type Request = { user_id: string; status: string };

/**
 * جوّه المجلس — القسم 23.
 * المرسح (المتحدثون) / المدرّج (المستمعون)، كريس الكلام ⏱،
 * طلبات الدور، تصفيق صوتي، تعليق مثبت، ملخص نصي، وإبلاغ من جوّه.
 */
let mentionSeq = 0;

export default function CouncilRoom() {
  useThemeContext();
  const { id: roomId, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const router = useRouter();
  const [room, setRoom] = useState<Room | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [speakingSeconds, setSpeakingSeconds] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(false);
  // المجالس صوت بس — الفيديو واللايف من النشر فقط (بند 7)
  const [floaters, setFloaters] = useState<{ id: number; emoji: string; x: number }[]>([]);
  const [mentionList, setMentionList] = useState<{ id: string; username: string | null; display_name: string | null }[]>([]);
  const [summaryText, setSummaryText] = useState("");
  const insets = useSafeAreaInsets();
  const [names, setNames] = useState<Record<string, string>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const [qaOpen, setQaOpen] = useState(false);
  const [questions, setQuestions] = useState<MajlisQuestion[]>([]);
  const [qDraft, setQDraft] = useState("");
  const [myVotes, setMyVotes] = useState<Record<string, boolean>>({});
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invitable, setInvitable] = useState<{ id: string; name: string }[]>([]);
  const [invited, setInvited] = useState<Record<string, boolean>>({});
  const [attended, setAttended] = useState<number | null>(null);
  const [lastEmoji, setLastEmoji] = useState("👏");
  const [toast, setToast] = useState<string | null>(null);
  const [polls, setPolls] = useState<MajlisPoll[]>([]);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQ, setPollQ] = useState("");
  const [pollOpts, setPollOpts] = useState<string[]>(["", ""]);
  const [pollMulti, setPollMulti] = useState(false);
  const [pollBusy, setPollBusy] = useState(false);
  const [joinPending, setJoinPending] = useState(false);
  const [joinReqs, setJoinReqs] = useState<MajlisJoinRequest[]>([]);
  const [joinOpen, setJoinOpen] = useState(false);
  const [rulesDraft, setRulesDraft] = useState("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const st: RoomSettings = { ...DEFAULT_SETTINGS, ...(room?.settings ?? {}) };
  const rejectSeen = useRef<Record<string, number>>({});
  const isHost = !!me && room?.host_id === me;
  const isMod = !isHost && members.some((m) => m.user_id === me && m.role === "moderator");
  // اختيارات المضيف العامة (إعدادات المجلس) بتحكم الغرفة لو مفيش اختيار صريح جوه الغرفة
  const hostAllowPolls = usePeerPref(room?.host_id, "majlis", "allowPolls", true);
  const hostPinRules = usePeerPref(room?.host_id, "majlis", "pinRules", true);
  const hostApproveJoin = usePeerPref(room?.host_id, "majlis", "approveJoin", false);
  const allowPolls = st.allowPolls ?? hostAllowPolls;
  const pinRules = st.pinRules ?? hostPinRules;
  const approveJoin = st.approveJoin ?? hostApproveJoin;
  const rulesText = String(st.rules ?? "").trim();
  const presence = usePresence();
  const myMember = members.find((m) => m.user_id === me);
  const [inviteDismissed, setInviteDismissed] = useState(false);
  const wasIn = useRef(false);

  /** خطأ RPC بالعربي. */
  function rpcMessage(msg: string): string {
    const m = msg.toLowerCase();
    if (m.includes("banned")) return "تم منعك من المجلس ده.";
    if (m.includes("ended")) return "المجلس انتهى.";
    if (m.includes("stage full")) return "المسرح كامل، زوّد عدد الكراسي أو نزّل متحدث.";
    if (m.includes("hands closed")) return "المضيف قفل طلبات الكلام.";
    if (m.includes("hand policy")) return "طلب الكلام مش متاح ليك في الغرفة دي.";
    if (m.includes("locked")) return "المضيف أوقف دخول أعضاء جدد دلوقتي.";
    if (m.includes("full")) return "الغرفة مكتملة.";
    if (m.includes("staff") || m.includes("host") || m.includes("moderator")) return "الإجراء ده مش متاح ليك.";
    return "مش اتنفّذ، جرّب تاني.";
  }
  /** بينفّذ RPC من الدوال المحمية، وبعدين بيحدّث صلاحيات الصوت فورًا (من غير إعادة دخول). */
  async function roomRpc(fn: string, args: Record<string, unknown> = {}, syncTarget?: string): Promise<boolean> {
    const { error: err } = await supabase.rpc(fn, { p_room: roomId, ...args });
    if (err) { Alert.alert("مش اتنفّذ", rpcMessage(err.message)); return false; }
    if (syncTarget !== undefined) void supabase.functions.invoke("voice-token", { body: { kind: "council", id: roomId, action: "sync", target: syncTarget || undefined } });
    return true;
  }

  const load = useCallback(async () => {
    try {
      setError(null);
      const { data: auth } = await supabase.auth.getUser();
      setMe(auth.user?.id ?? null);

      const cols = "id, host_id, title, topic, description, kind, status, speak_policy, is_live, is_recorded, speaker_slots, created_at, ended_at, scheduled_at";
      let { data: r, error: rerr } = await supabase.from("majlis_rooms").select(`${cols}, settings`).eq("id", roomId).single();
      // لو عمود settings لسه مش موجود (المايجريشن ما اتشغلتش) نرجع للأعمدة القديمة
      if (rerr) ({ data: r, error: rerr } = await supabase.from("majlis_rooms").select(cols).eq("id", roomId).single());
      if (rerr) throw rerr;
      setRoom(r as unknown as Room);
      // البث المباشر له شاشة مستقلة: أي مدخل (قايمة، إشعار، اكتشاف) يتحوّل لها
      if ((r as unknown as { settings?: { live?: boolean }; status?: string }).settings?.live && (r as unknown as { status?: string }).status !== "ended") { router.replace(`/live/${roomId}` as never); return; }

      const { data: mem } = await supabase
        .from("majlis_members")
        .select("user_id, role, left_at, hand_raised_at, invited_to_speak, muted_by_mod")
        .eq("room_id", roomId)
        .is("left_at", null);
      setMembers((mem ?? []) as Member[]);
      const memberIds = Array.from(new Set((mem ?? []).map((m) => m.user_id as string)));
      if (memberIds.length) {
        const { data: profs } = await supabase.from("profiles").select("id, username, display_name").in("id", memberIds);
        setNames(Object.fromEntries((profs ?? []).map((p) => [p.id as string, (p.display_name ?? p.username ?? "عضو") as string])));
      }

      const { data: msgs } = await supabase
        .from("majlis_messages")
        .select("id, sender_id, body, pinned, applause_count, is_summary, created_at")
        .eq("room_id", roomId)
        .order("created_at", { ascending: true })
        .limit(200);
      setMessages((msgs ?? []) as Msg[]);

      const { data: reqs } = await supabase
        .from("majlis_requests")
        .select("user_id, status")
        .eq("room_id", roomId);
      setRequests((reqs ?? []) as Request[]);
      // استطلاعات الغرفة + طلبات الانضمام للمضيف/المشرف
      void listPolls(roomId).then(setPolls);
      const amHost = !!auth.user?.id && r?.host_id === auth.user.id;
      const amMod = (mem ?? []).some((m) => m.user_id === auth.user?.id && m.role === "moderator");
      if (amHost || amMod) void listJoinRequests(roomId).then(setJoinReqs);
      const myReq = (reqs ?? []).find((q: { user_id: string }) => q.user_id === auth.user?.id) as Request | undefined;
      if (auth.user?.id && myReq?.status === "declined" && !rejectSeen.current[auth.user.id]) rejectSeen.current[auth.user.id] = Date.now();
    } catch (e) {
      setError(friendlyError(e, "تعذّر تحميل المجلس"));
    } finally {
      setLoading(false);
    }
  }, [roomId]);
  const pull = usePullRefresh(() => load());

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await load();
    })();
    return () => {
      active = false;
    };
  }, [load]);

  // تحديث لحظي لقايمة الأعضاء/الطلبات/الغرفة (دعوة الكلام، الموافقة، الكتم، الطرد، الإنهاء)
  useEffect(() => {
    if (!roomId) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => { if (t) clearTimeout(t); t = setTimeout(() => { void load(); }, 250); };
    const ch = supabase.channel(`wanas-room-db-${roomId}-${Date.now()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "majlis_members", filter: `room_id=eq.${roomId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "majlis_requests", filter: `room_id=eq.${roomId}` }, refresh)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "majlis_rooms", filter: `id=eq.${roomId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "majlis_questions", filter: `room_id=eq.${roomId}` }, () => { void listQuestions(roomId).then(setQuestions); })
      .on("postgres_changes", { event: "*", schema: "public", table: "majlis_polls", filter: `room_id=eq.${roomId}` }, () => { void listPolls(roomId).then(setPolls); })
      .on("postgres_changes", { event: "*", schema: "public", table: "majlis_poll_votes" }, () => { void listPolls(roomId).then(setPolls); })
      .on("postgres_changes", { event: "*", schema: "public", table: "majlis_join_requests", filter: `room_id=eq.${roomId}` }, () => { void listJoinRequests(roomId).then(setJoinReqs); })
      .subscribe();
    return () => { if (t) clearTimeout(t); void supabase.removeChannel(ch); };
  }, [roomId, load]);

  // اتشلت من المجلس (طرد/حظر)؟
  useEffect(() => {
    if (!me || isHost || loading) return;
    if (myMember) { wasIn.current = true; return; }
    if (wasIn.current && room?.status !== "ended") {
      wasIn.current = false;
      Alert.alert("اتشلت من المجلس", "المضيف أو المشرف شالك من المجلس ده.", [{ text: "تمام", onPress: () => router.back() }]);
    }
  }, [myMember, me, isHost, loading, room?.status]);
  useEffect(() => { if (!myMember?.invited_to_speak) setInviteDismissed(false); }, [myMember?.invited_to_speak]);

  // join the room as listener (idempotent)
  useEffect(() => {
    if (!me || !room) return;
    let active = true;
    (async () => {
      const already = members.some((m) => m.user_id === me);
      if (already) return;
      const { data: jr, error: je } = await supabase.rpc("join_room", { p_room: room.id });
      if (je) { Alert.alert("مش مسموح", rpcMessage(je.message)); router.back(); return; }
      if ((jr as { pending?: boolean } | null)?.pending) { if (active) setJoinPending(true); return; }
      if (active) { setJoinPending(false); await load(); }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, room?.id]);

  // طلب الانضمام مستني موافقة: أول ما نتقبل، نطفي شاشة الانتظار (مع فحص كل ١٢ ثانية كاحتياط)
  useEffect(() => {
    if (!joinPending) return;
    const t = setInterval(async () => {
      if (!roomId || !me) return;
      const { data } = await supabase.from("majlis_members").select("user_id").eq("room_id", roomId).eq("user_id", me).is("left_at", null).limit(1);
      if (data && data.length) { setJoinPending(false); void load(); }
    }, 12000);
    return () => clearInterval(t);
  }, [joinPending, roomId, me, load]);
  useEffect(() => { if (myMember && joinPending) setJoinPending(false); }, [myMember, joinPending]);

  async function vote(p: MajlisPoll, idx: number) {
    if (p.closed_at) return;
    const { error: e } = await votePoll(p.id, idx);
    if (e) { showToast(rpcMessage(e.message)); return; }
    void listPolls(roomId).then(setPolls);
  }
  async function publishPoll() {
    const q = pollQ.trim();
    const opts = pollOpts.map((o) => o.trim()).filter(Boolean);
    if (q.length < 2) return Alert.alert("السؤال قصير", "اكتب سؤال الاستطلاع.");
    if (opts.length < 2) return Alert.alert("محتاج اختيارين", "اكتب اختيارين على الأقل.");
    setPollBusy(true);
    const { error: e } = await createPoll(roomId, q, opts, pollMulti);
    setPollBusy(false);
    if (e) return Alert.alert("الاستطلاع مطلعش", rpcMessage(e.message));
    setPollQ(""); setPollOpts(["", ""]); setPollMulti(false); setPollOpen(false);
    showToast("الاستطلاع اتفتح");
    void listPolls(roomId).then(setPolls);
  }
  async function shutPoll(p: MajlisPoll) {
    const { error: e } = await closePoll(p.id);
    if (e) return showToast(rpcMessage(e.message));
    void listPolls(roomId).then(setPolls);
  }
  async function decide(req: MajlisJoinRequest, ok: boolean) {
    const { error: e } = await decideJoin(roomId, req.user_id, ok);
    if (e) return Alert.alert("مش اتنفّذ", rpcMessage(e.message));
    setJoinReqs((cur) => cur.filter((x) => x.user_id !== req.user_id));
    showToast(ok ? "اتقبل الانضمام" : "الطلب اترفض");
  }
  async function saveRules() {
    await saveSettings({ rules: rulesDraft.trim().slice(0, 600) });
    setRulesDraft("");
    showToast("القواعد اتحفظت");
  }

  // speaking timer for the host / approved speaker
  useEffect(() => {
    const myRole = members.find((m) => m.user_id === me)?.role;
    const canSpeak = isHost || myRole === "speaker";
    if (canSpeak && room?.status === "live") {
      timerRef.current = setInterval(() => setSpeakingSeconds((s) => s + 1), 1000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [me, members, isHost, room?.status]);

  // كرسي الكلام: تنبيه قبل 30 ثانية وتنزيل المتحدث للمدرّج عند انتهاء المدة
  useEffect(() => {
    const limit = (st.speakerLimit ?? 0) * 60;
    const myRole = members.find((m) => m.user_id === me)?.role;
    if (!limit || isHost || myRole !== "speaker" || room?.status !== "live") return;
    if (speakingSeconds === limit - 30) showToast("باقي 30 ثانية على وقتك");
    if (speakingSeconds >= limit) {
      showToast("انتهى وقتك — رجعناك للمدرّج");
      setSpeakingSeconds(0);
      void roomRpc("move_to_audience", { p_target: me }, "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speakingSeconds]);

  /** المضيف يدير الأدوار: مشرف / متحدث / مستمع. */
  function manageMember(m: Member) {
    if (!(isHost || isMod) || m.role === "host" || m.user_id === me) return;
    if (isMod && m.role === "moderator") return;
    const act = async (fn: string, args: Record<string, unknown> = {}) => { await roomRpc(fn, { p_target: m.user_id, ...args }, m.user_id); await load(); };
    const nm = names[m.user_id] ?? "العضو";
    Alert.alert(nm, "اختار إجراء", [
      ...(isHost && m.role !== "moderator" ? [{ text: "تعيين مشرف", onPress: () => void act("set_cohost", { p_on: true }) }] : []),
      ...(isHost && m.role === "moderator" ? [{ text: "شيل الإشراف", onPress: () => void act("set_cohost", { p_on: false }) }] : []),
      ...(m.role === "listener" ? [{ text: "إعطاء المايك", onPress: () => void (async () => {
        const { error: ge } = await supabase.rpc("give_mic", { p_room: roomId, p_target: m.user_id });
        if (ge && /give_mic|does not exist|schema cache/i.test(ge.message)) { await act(m.hand_raised_at ? "approve_hand" : "invite_to_speak"); return; }
        if (ge) { Alert.alert("مش اتنفّذ", rpcMessage(ge.message)); return; }
        void supabase.functions.invoke("voice-token", { body: { kind: "council", id: roomId, action: "sync", target: m.user_id } });
        await load();
      })() }] : []),
      ...(m.role === "listener" && m.hand_raised_at ? [{ text: "اسمح له يتكلم", onPress: () => void act("approve_hand") }] : []),
      ...(m.role === "listener" && !m.hand_raised_at ? [{ text: "ادعيه للكلام", onPress: () => void act("invite_to_speak") }] : []),
      ...(m.role !== "listener" ? [{ text: m.muted_by_mod ? "فك الكتم" : "اكتمه", onPress: () => void act("mod_mute", { p_muted: !m.muted_by_mod }) }] : []),
      ...(m.role !== "listener" ? [{ text: "سحب المايك (إنزال للمدرّج)", onPress: () => void act("move_to_audience") }] : []),
      { text: "طرد وحظر من الغرفة", style: "destructive" as const, onPress: () => void act("remove_from_room") },
      { text: "إلغاء", style: "cancel" as const },
    ]);
  }

  async function saveSettings(patch: Partial<RoomSettings>) {
    const next = { ...st, ...patch };
    setRoom((r) => (r ? { ...r, settings: next } : r));
    const { error: err } = await supabase.from("majlis_rooms").update({ settings: next }).eq("id", roomId);
    if (err) Alert.alert("الإعداد مش اتحفظ", `${err.message} — شغّل migration 20261108000100`);
  }


  async function loadQuestions() {
    if (!roomId) return;
    setQuestions(await listQuestions(roomId));
    if (me) {
      const { data } = await supabase.from("majlis_question_votes").select("question_id").eq("user_id", me);
      setMyVotes(Object.fromEntries((data ?? []).map((v: { question_id: string }) => [v.question_id, true])));
    }
  }
  useEffect(() => { if (qaOpen || st.qa) void loadQuestions(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qaOpen, st.qa, me, roomId]);
  async function sendQuestion() {
    const b = qDraft.trim();
    if (b.length < 3) return Alert.alert("السؤال قصير", "اكتب سؤالك في ٣ حروف على الأقل.");
    const { error: e } = await supabase.rpc("ask_question", { p_room: roomId, p_body: b });
    if (e) return Alert.alert("السؤال مبعتش", rpcMessage(e.message));
    setQDraft(""); void loadQuestions();
  }
  async function qAct(fn: "vote" | "pick" | "unpick" | "done" | "hide", id: string) {
    const r = fn === "vote" ? await voteQuestion(id) : fn === "pick" ? await pickQuestion(id, true) : fn === "unpick" ? await pickQuestion(id, false) : await finishQuestion(id, fn === "hide");
    if (r.error) return Alert.alert("مش ماشي", rpcMessage(r.error.message));
    void loadQuestions();
  }
  async function openInvite() {
    setInviteOpen(true);
    if (!me) return;
    const [a, b] = await Promise.all([
      supabase.from("follows").select("follower_id").eq("followed_id", me).limit(60),
      supabase.from("follows").select("followed_id").eq("follower_id", me).limit(60),
    ]);
    const ids = Array.from(new Set([...(a.data ?? []).map((x: { follower_id: string }) => x.follower_id), ...(b.data ?? []).map((x: { followed_id: string }) => x.followed_id)]));
    if (!ids.length) return setInvitable([]);
    const { data: profs } = await supabase.from("profiles").select("id, username, display_name").in("id", ids);
    setInvitable((profs ?? []).map((p: { id: string; username: string | null; display_name: string | null }) => ({ id: p.id, name: p.display_name ?? p.username ?? "عضو" })));
  }
  async function sendInvite(uid: string) {
    const { error: e } = await inviteToRoom(roomId, uid);
    if (e) return Alert.alert("الدعوة ماوصلتش", rpcMessage(e.message));
    setInvited((m) => ({ ...m, [uid]: true }));
  }
  async function highlight() {
    const { error: e } = await markHighlight(roomId, undefined);
    showToast(e ? "ماقدرناش نعلّم اللحظة" : "اتعلّمت اللحظة");
  }

  async function startNow() {
    await supabase.from("majlis_rooms").update({ status: "live", is_live: true }).eq("id", roomId);
    await load();
  }

  async function cycleSlots() {
    const order = [2, 4, 6, 8];
    const cur = room?.speaker_slots ?? 4;
    const next = order[(order.indexOf(cur) + 1) % order.length] ?? 4;
    const { error: err } = await supabase.from("majlis_rooms").update({ speaker_slots: next }).eq("id", roomId);
    if (err) Alert.alert("مش اتغير", err.message);
    else await load();
  }

  // ملخص الإحصائيات بعد الانتهاء
  useEffect(() => {
    if (room?.status !== "ended" || !roomId) return;
    void supabase.from("majlis_members").select("user_id", { count: "exact", head: true }).eq("room_id", roomId).then(({ count }) => setAttended(count ?? 0));
  }, [room?.status, roomId]);

  // القبول التلقائي بيتم في السيرفر (raise_hand)

  // تفاعلات حية داخل الغرفة (بث لحظي)
  const reactChan = useRef<ReturnType<typeof supabase.channel> | null>(null);
  useEffect(() => {
    if (!roomId) return;
    const ch = supabase.channel(`wanas-room-react-${roomId}-${Date.now()}`, { config: { broadcast: { self: true } } });
    ch.on("broadcast", { event: "react" }, ({ payload }) => {
      const id = Date.now() + Math.random();
      setFloaters((f) => [...f.slice(-14), { id, emoji: String(payload?.emoji ?? "❤️"), x: Math.random() * 70 }]);
      setTimeout(() => setFloaters((f) => f.filter((x) => x.id !== id)), 2600);
    }).subscribe();
    reactChan.current = ch;
    return () => { void supabase.removeChannel(ch); reactChan.current = null; };
  }, [roomId]);
  const lastReactions = useRef<number[]>([]);
  function sendReaction(emoji: string) {
    if (!st.reactions && !isHost) return;
    setLastEmoji(emoji);
    const now = Date.now();
    lastReactions.current = lastReactions.current.filter((t) => now - t < 3000);
    if (lastReactions.current.length >= 5) return; // حد أقصى 5 تفاعلات كل 3 ثواني
    lastReactions.current.push(now);
    void reactChan.current?.send({ type: "broadcast", event: "react", payload: { emoji } });
  }

  async function raiseHand() {
    if (!me) return;
    const mine = requests.find((r) => r.user_id === me);
    if (mine?.status === "declined") {
      const seen = (rejectSeen.current[me] ??= Date.now());
      if (Date.now() - seen < 120000) return Alert.alert("المضيف مش جاهز دلوقتي", "تقدر تطلب تاني بعد دقيقتين.");
    }
    delete rejectSeen.current[me];
    // الشروط (مين يطلب، القبول التلقائي، المسرح الكامل) بتتأكد من السيرفر
    if (await roomRpc("raise_hand", {}, "")) await load();
  }

  async function cancelHand() {
    if (!me) return;
    await roomRpc("lower_hand");
    await load();
  }

  async function approve(userId: string, approve: boolean) {
    await roomRpc(approve ? "approve_hand" : "decline_hand", { p_target: userId }, userId);
    await load();
  }

  async function sendComment() {
    if (!me || draft.trim().length < 1) return;
    const myRole = members.find((m) => m.user_id === me)?.role;
    const staff = isHost || myRole === "moderator" || myRole === "speaker";
    if (st.comments === "closed" && !isHost) return Alert.alert("التعليقات مقفولة", "المضيف قفل التعليقات.");
    if (st.comments === "speakers" && !staff) return Alert.alert("للمتحدثين بس", "التعليقات متاحة للمتحدثين فقط.");
    const wcp = room?.host_id ? await peerPref<string>(room.host_id, "majlis", "whoCanPost", "all") : "all";
    if (!isHost && wcp === "owner") return Alert.alert("النشر مقفول", "صاحب المجلس مقفل النشر عليه هو بس.");
    if (!isHost && wcp === "mods" && myRole !== "moderator") return Alert.alert("للمشرفين بس", "النشر في المجلس للمشرفين بس.");
    const body = draft.trim();
    setDraft("");
    const { error: err } = await supabase
      .from("majlis_messages")
      .insert({ room_id: roomId, sender_id: me, body });
    if (err) setDraft(body);
    else {
      // المنشن شغال لأي شخص (جوه الغرفة أو بره) — بنبعتله إشعار mention
      const handles = Array.from(body.matchAll(/@([A-Za-z0-9_]{3,30})/g)).map((m) => m[1]);
      if (handles.length) {
        const { data: users } = await supabase.from("profiles").select("id, username").in("username", handles);
        const rows = (users ?? []).filter((u: { id: string }) => u.id !== me).map((u: { id: string }) => ({
          recipient_id: u.id,
          actor_id: me,
          kind: "mention",
          payload: { council: roomId, title: room?.title ?? "", text: body.slice(0, 120) },
        }));
        if (rows.length) await supabase.from("notifications").insert(rows);
      }
      await load();
    }
  }

  function pickMention(u: { username: string | null }) {
    if (!u.username) return;
    setDraft((d) => `${d.replace(/@([A-Za-z0-9_]{0,30})$/, "")}@${u.username} `);
    setMentionList([]);
  }

  async function applause(msg: Msg) {
    await supabase
      .from("majlis_messages")
      .update({ applause_count: msg.applause_count + 1 })
      .eq("id", msg.id);
    await load();
  }

  async function pin(msg: Msg) {
    if (!isHost) return;
    await supabase.from("majlis_messages").update({ pinned: !msg.pinned }).eq("id", msg.id);
    await load();
  }

  async function endCouncil() {
    Alert.alert("اقفل المجلس؟", "هيتقفل المجلس للمستمعين وتقدر تنشر ملخص.", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "اقفل",
        onPress: async () => {
          await roomRpc("end_room");
          await load();
        },
      },
    ]);
  }

  /** حذف الغرفة نهائيًا (للمضيف) — بيقفل الجلسة ويمسح الغرفة وقوائمها. */
  async function deleteRoom() {
    if (!roomId || !isHost) return;
    Alert.alert("تحذف الغرفة؟", "هتقفل الجلسة وتتشال الغرفة من المجالس. الخطوة دي مش بترجع.", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "احذف",
        style: "destructive",
        onPress: async () => {
          const now = new Date().toISOString();
          const { error: endErr } = await supabase
            .from("majlis_rooms")
            .update({ status: "ended", is_live: false, ended_at: now })
            .eq("id", roomId);
          if (endErr) {
            Alert.alert("مش اتحذفت", endErr.message);
            return;
          }
          const { error: delErr } = await supabase
            .from("majlis_rooms")
            .update({ deleted_at: now })
            .eq("id", roomId)
            .eq("host_id", me);
          if (delErr) {
            // لو مفيش عمود deleted_at، بنمسح الصف نفسه (RLS بتسمح للمضيف بس)
            const { error: hardErr } = await supabase.from("majlis_rooms").delete().eq("id", roomId).eq("host_id", me);
            if (hardErr) {
              Alert.alert("اتقفلت بس مش اتمسحت", `اتقفلت الجلسة. الحذف النهائي: ${hardErr.message}`);
              await load();
              return;
            }
          }
          Alert.alert("اتمسحت الغرفة", "المجلس اتقفل والغرفة اتشالت.");
          router.replace("/(tabs)/councils");
        },
      },
    ]);
  }
  async function publishSummary() {
    if (!me || summaryText.trim().length < 5) return;
    const { error: err } = await supabase.from("majlis_messages").insert({
      room_id: roomId,
      sender_id: me,
      body: summaryText.trim(),
      is_summary: true,
    });
    if (err) {
      Alert.alert("تعذّر النشر", err.message);
      return;
    }
    await supabase.from("majlis_rooms").update({ summary: summaryText.trim() }).eq("id", roomId);
    setSummaryOpen(false);
    setSummaryText("");
    await load();
  }

  function report() {
    Alert.alert("إبلاغ عن المجلس", "هنراجع المجلس ونبلّغك بالنتيجة.", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "إبلاغ",
        onPress: async () => {
          if (!me) return;
          const { error: err } = await supabase.from("majlis_reports").insert({
            room_id: roomId,
            reporter_id: me,
            reason: "بلاغ من جوّه المجلس",
          });
          Alert.alert(err ? "تعذّر الإرسال" : "تم الإرسال", err?.message ?? "هنراجع البلاغ قريباً");
        },
      },
    ]);
  }

  const stage = members.filter((m) => m.role === "host" || m.role === "moderator" || m.role === "speaker");
  const audience = members.filter((m) => m.role === "listener").sort((a, b) => (a.hand_raised_at ? 0 : 1) - (b.hand_raised_at ? 0 : 1) || String(a.hand_raised_at ?? "").localeCompare(String(b.hand_raised_at ?? "")));

  /** نسخ فعلي للرابط + رسالة «تم نسخ الرابط ✔» — من غير Alert ولا رابط خارجي. */
  async function copyLink() {
    if (!roomId) return;
    const url = wanasWebLink(`/council/${roomId}`);
    await Clipboard.setStringAsync(url);
    setToast("تم نسخ الرابط");
    setTimeout(() => setToast(null), 2000);
  }
  function showToast(t: string) {
    setToast(t);
    setTimeout(() => setToast(null), 2500);
  }
  const pinnedMsg = messages.find((m) => m.pinned);
  const pending = requests.filter((r) => r.status === "pending");
  const limitSec = (st.speakerLimit ?? 0) * 60;
  const shown = !isHost && limitSec > 0 ? Math.max(0, limitSec - speakingSeconds) : speakingSeconds;
  const mm = String(Math.floor(shown / 60)).padStart(2, "0");
  const ss = String(shown % 60).padStart(2, "0");

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.goldText} />
      </View>
    );
  }

  return (
    <KeyboardAvoid style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 24}>
      {/* Header — الشريط العلوي يبدأ تحت insets.top (Safe Area) وكل زر 48dp على الأقل */}
      <View style={[styles.topBar, { paddingTop: insets.top + 6, minHeight: 56 + insets.top }]}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} accessibilityLabel="رجوع">
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>{room?.title ?? name}</Text>
          <Text style={styles.sub}>
            {room?.status === "ended" ? "منتهي" : room?.status === "live" || room?.is_live ? "● مباشر" : room?.status === "scheduled" ? "مجدول" : "منتهي"}
            {room?.is_recorded && room?.status !== "ended" && (room?.status === "live" || room?.is_live) ? " · بيتسجل" : ""}
            {` · ${members.length} حاضر`}
          </Text>
        </View>
        <Pressable onPress={() => setMenuOpen(true)} style={styles.iconBtn} accessibilityLabel="المزيد">
          <Ionicons name="ellipsis-horizontal" size={24} color={colors.text} />
        </Pressable>
      </View>
      {room?.status === "scheduled" && (
        <View style={{ marginHorizontal: 16, marginTop: 8, padding: 14, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 4 }} accessibilityLiveRegion="polite">
          <Text style={{ color: colors.goldText, fontFamily: "Cairo_700Bold", fontSize: 14, textAlign: "right" }}>غرفة الانتظار</Text>
          <Text style={{ color: colors.muted, fontSize: 12, textAlign: "right" }}>
            {room.scheduled_at ? `المجلس هيبدأ ${new Date(room.scheduled_at).toLocaleString("ar-EG-u-nu-latn", { weekday: "long", hour: "numeric", minute: "2-digit" })}. ` : ""}لما المضيف يبدأ هتقدر تدخل البث من هنا.
          </Text>
        </View>
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}

      {joinPending && (
        <View style={styles.waitBox} accessibilityLiveRegion="polite">
          <Ionicons name="time-outline" size={22} color={colors.goldText} />
          <Text style={styles.waitTitle}>طلبك مستني موافقة المضيف</Text>
          <Text style={styles.waitBody}>هتقدر تدخل وتشارك أول ما المضيف يقبل الطلب. سيبك في الصفحة دي.</Text>
        </View>
      )}

      {!!rulesText && pinRules && (
        <View style={styles.rulesBox}>
          <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 6 }}>
            <DrawnIcon name="document-text-outline" size={16} color={colors.goldText} />
            <Text style={styles.rulesTitle}>قواعد المجلس</Text>
          </View>
          <Text style={styles.rulesBody}>{rulesText}</Text>
        </View>
      )}

      <ScrollView {...pull} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 30 + insets.bottom }}>
        {/* الصوت جوه ونس — زر الدخول الكبير 56dp */}
        {room?.status !== "ended" && (<Pressable style={styles.voiceBanner} onPress={() => roomId && startActiveCall({ kind: "council", room: String(roomId), name: room?.title ?? "مجلس", video: false })} accessibilityLabel="انضم بالصوت">
          <Ionicons name="mic" size={20} color={colors.ink} />
          <Text style={styles.voiceBannerText}>ادخل بالصوت</Text>
        </Pressable>)}
        <Pressable style={styles.linkBtn} onPress={copyLink} accessibilityLabel="نسخ رابط المجلس">
          <DrawnIcon name="link-outline" size={18} color={colors.goldText} />
          <Text style={styles.voiceLink}>لينك المجلس — اضغط للنسخ</Text>
        </Pressable>

        {!isHost && (myMember?.role === "speaker" || myMember?.role === "moderator") && room?.status !== "ended" && (
          <Pressable style={[styles.raiseBtn, { backgroundColor: colors.surface2 }]} onPress={() => void roomRpc("move_to_audience", { p_target: me }, "").then(() => load())}>
            <Ionicons name="arrow-down-circle-outline" size={20} color={colors.text} />
            <Text style={[styles.raiseText, { color: colors.text }]}>انزل للمدرّج</Text>
          </Pressable>
        )}

        {/* Stage */}
        <Text style={[styles.sectionLabel, { color: colors.goldText }]}>المسرح</Text>
        <View style={styles.stage}>
          {stage.map((m) => (
            <Pressable key={m.user_id} style={styles.speakerWrap} onPress={() => manageMember(m)} disabled={!(isHost || isMod) || m.role === "host"}>
              <SpeakingRing active={presence.speaking.includes(m.user_id)} size={92}>
                <Avatar initial={(names[m.user_id] ?? "و").slice(0, 1)} color={colors.surface3} size={92} userId={m.user_id} />
                {(m.muted_by_mod || presence.muted.includes(m.user_id)) && (
                  <View style={{ position: "absolute", bottom: 0, right: 0, backgroundColor: colors.red, borderRadius: 11, width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="mic-off" size={13} color="#fff" />
                  </View>
                )}
              </SpeakingRing>
              <Text style={styles.speakerRole} numberOfLines={1}>{names[m.user_id] ?? (m.role === "host" ? "المضيف" : "متحدث")}{m.role === "host" && names[m.user_id] ? " · مضيف" : m.role === "moderator" ? " · مشرف" : ""}</Text>
              {m.role !== "host" && (
                <Text style={styles.timer}>⏱ {mm}:{ss}</Text>
              )}
            </Pressable>
          ))}
          {stage.length === 0 && <Text style={styles.empty}>مفيش متحدثين على المرسح لسه</Text>}
        </View>

        {/* Audience */}
        <Text style={styles.sectionLabel}>المدرّج ({audience.length})</Text>
        <View style={styles.audience}>
          {audience.slice(0, 24).map((m) => (
            <Pressable key={m.user_id} onPress={() => manageMember(m)} disabled={!(isHost || isMod)}>
              <View>
                <Avatar initial={(names[m.user_id] ?? "س").slice(0, 1)} color={colors.surface2} size={52} userId={m.user_id} />
                {!!m.hand_raised_at && (isHost || isMod) && <View style={{ position: "absolute", top: -6, right: -4 }}><Ionicons name="hand-left" size={16} color={colors.gold} /></View>}
              </View>
            </Pressable>
          ))}
          {audience.length === 0 && <Text style={styles.empty}>لسه محدش دخل المدرّج</Text>}
        </View>

        {/* Hand raise / host approvals */}
        {!isHost && !isMod && (() => {
          const mine = requests.find((r) => r.user_id === me);
          const waiting = mine?.status === "pending";
          return (
            <Pressable style={[styles.raiseBtn, waiting && { opacity: 0.85 }]} onPress={waiting ? cancelHand : raiseHand}>
              <Ionicons name={waiting ? "close-circle-outline" : "hand-left-outline"} size={20} color={colors.ink} />
              <Text style={styles.raiseText}>{waiting ? "إلغاء الطلب" : mine?.status === "declined" ? "اطلب تاني" : "ارفع إيدك للكلام"}</Text>
            </Pressable>
          );
        })()}

        {(isHost || isMod) && pending.length > 0 && (
          <View style={styles.requestsBox}>
            <Text style={styles.sectionLabel}>طلبات الكلام ({pending.length})</Text>
            {pending.map((r) => (
              <View key={r.user_id} style={styles.requestRow}>
                <Text style={styles.requestName}>{names[r.user_id] ?? "عضو"}</Text>
                <Pressable style={styles.approveBtn} onPress={() => approve(r.user_id, true)}>
                  <Text style={styles.approveText}>اسمح</Text>
                </Pressable>
                <Pressable style={styles.declineBtn} onPress={() => approve(r.user_id, false)}>
                  <Text style={styles.declineText}>اعتذر</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        {/* Pinned comment */}
        {pinnedMsg && (
          <View style={styles.pinnedBox}>
            <Text style={styles.pinnedLabel}>مثبت</Text>
            <Text style={styles.pinnedBody}>{pinnedMsg.body}</Text>
          </View>
        )}

        {/* استطلاعات المجلس */}
        {(polls.length > 0 || (allowPolls && !joinPending)) && (
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={styles.sectionLabel}>استطلاعات{polls.length ? ` (${polls.length})` : ""}</Text>
              {allowPolls && !joinPending && room?.status !== "ended" && (
                <Pressable style={styles.pollAdd} onPress={() => setPollOpen(true)} accessibilityLabel="استطلاع جديد">
                  <Ionicons name="add" size={16} color={colors.goldText} />
                  <Text style={styles.pollAddTx}>استطلاع</Text>
                </Pressable>
              )}
            </View>
            {polls.map((p) => {
              const total = p.counts.reduce((a, b) => a + b, 0);
              return (
                <View key={p.id} style={styles.pollCard}>
                  <Text style={styles.pollQ}>{p.question}</Text>
                  {p.options.map((opt, i) => {
                    const c = p.counts[i] ?? 0;
                    const pct = total ? Math.round((c / total) * 100) : 0;
                    const voted = p.mine.includes(i);
                    return (
                      <Pressable
                        key={i}
                        onPress={() => void vote(p, i)}
                        disabled={!!p.closed_at}
                        style={[styles.pollOpt, voted && { borderColor: colors.gold }]}
                        accessibilityLabel={`${opt} — ${pct}%`}
                      >
                        <View style={[styles.pollBar, { width: `${pct}%` }, voted && { backgroundColor: colors.gold }]} />
                        <View style={{ flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center" }}>
                          <Text style={[styles.pollOptTx, voted && { fontFamily: "Cairo_700Bold", color: colors.text }]}>{opt}</Text>
                          <Text style={styles.pollPct}>{pct}%</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                  <View style={{ flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={styles.pollMeta}>
                      {total} صوت{p.allow_multi ? " · اختيار أكتر من واحد" : ""}{p.closed_at ? " · اتقفل" : ""}
                    </Text>
                    {!p.closed_at && (isHost || isMod || p.author_id === me) && (
                      <Pressable onPress={() => void shutPoll(p)} hitSlop={8}>
                        <Text style={styles.pollClose}>اقفل التصويت</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* Comments */}
        <Text style={styles.sectionLabel}>التعليقات</Text>
        {messages.filter((m) => !m.is_summary).length === 0 && (
          <Text style={styles.empty}>ابدأ الكلام — أول تعليق بيفتح الونس</Text>
        )}
        {messages
          .filter((m) => !m.is_summary)
          .map((m) => (
            <Pressable key={m.id} onLongPress={() => pin(m)} style={styles.comment}>
              <Text style={styles.commentBody}>{m.body}</Text>
              <View style={styles.commentMeta}>
                <Pressable onPress={() => applause(m)} style={styles.applauseBtn}>
                  <IText style={styles.applauseText}>👏 {m.applause_count}</IText>
                </Pressable>
                {m.pinned && <Text style={styles.pinnedTag}>مثبت</Text>}
              </View>
            </Pressable>
          ))}

        {messages
          .filter((m) => m.is_summary)
          .map((m) => (
            <View key={m.id} style={styles.summaryCard}>
              <Text style={styles.summaryLabel}>ملخص المجلس</Text>
              <Text style={styles.summaryBody}>{m.body}</Text>
            </View>
          ))}

        {room?.status === "ended" && (() => {
          const mins = room.created_at && room.ended_at ? Math.max(1, Math.round((new Date(room.ended_at).getTime() - new Date(room.created_at).getTime()) / 60000)) : null;
          const claps = messages.reduce((n, m) => n + (m.applause_count ?? 0), 0);
          return (
            <View style={styles.statsBox}>
              <Text style={styles.sectionLabel}>ملخص المجلس</Text>
              <View style={styles.statsRow}>
                <View style={styles.stat}><Text style={styles.statNum}>{mins ?? "—"}</Text><Text style={styles.statLbl}>دقيقة</Text></View>
                <View style={styles.stat}><Text style={styles.statNum}>{attended ?? "—"}</Text><Text style={styles.statLbl}>حضور</Text></View>
                <View style={styles.stat}><Text style={styles.statNum}>{messages.length}</Text><Text style={styles.statLbl}>تعليق</Text></View>
                <View style={styles.stat}><Text style={styles.statNum}>{claps}</Text><Text style={styles.statLbl}>تصفيق</Text></View>
              </View>
            </View>
          );
        })()}

        {isHost && room?.status === "ended" && (
          <>
            <Pressable style={styles.summaryBtn} onPress={() => setSummaryOpen(true)}>
              <DrawnIcon name="document-text-outline" size={18} color={colors.ink} />
              <Text style={styles.summaryBtnText}>اكتب ملخص المجلس</Text>
            </Pressable>
            <Pressable style={styles.deleteBtn} onPress={deleteRoom}>
              <DrawnIcon name="trash-outline" size={17} color={colors.red} />
              <Text style={styles.deleteBtnText}>حذف الغرفة نهائيًا</Text>
            </Pressable>
          </>
        )}
      </ScrollView>

      {(st.reactions || isHost) && room?.status !== "ended" && (
        <View style={styles.reactBar} pointerEvents="box-none">
          {reactOpen &&
            ["👏", "❤️", "😂", "🔥", "💯", "🌹", "🤩", "🥺", "🤝", "😍"].map((e) => (
              <Pressable key={e} onPress={() => sendReaction(e)} style={styles.reactBtn} accessibilityLabel={`تفاعل ${e}`}>
                <IText style={{ fontSize: 20 }}>{e}</IText>
              </Pressable>
            ))}
          <Pressable
            onPress={() => (reactOpen ? setReactOpen(false) : sendReaction(lastEmoji))}
            onLongPress={() => setReactOpen(true)}
            style={[styles.reactBtn, { backgroundColor: colors.gold }]}
            accessibilityLabel="تفاعل — ضغطة = آخر تفاعل، ضغطة مطوّلة = كل التفاعلات"
          >
            <IText style={{ fontSize: 22 }}>{reactOpen ? "✕" : lastEmoji}</IText>
          </Pressable>
        </View>
      )}
      {floaters.map((f) => (
        <IText key={f.id} style={[styles.floater, { left: `${10 + f.x}%` }]} pointerEvents="none">{f.emoji}</IText>
      ))}
      <Modal visible={!!myMember?.invited_to_speak && !inviteDismissed && room?.status !== "ended"} transparent animationType="fade" onRequestClose={() => setInviteDismissed(true)}>
        <View style={styles.backdrop}>
          <View style={{ margin: 24, marginTop: "auto", marginBottom: "auto", backgroundColor: colors.surface2, borderRadius: 18, padding: 20, gap: 12, alignItems: "center" }}>
            <AppIcon name="mic" size={42} />
            <Text style={{ color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", textAlign: "center" }}>عايزينك تتكلم</Text>
            <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center" }}>المضيف دعاك تطلع المسرح وتفتح الميكروفون.</Text>
            <View style={{ flexDirection: "row-reverse", gap: 10 }}>
              <Pressable style={styles.approveBtn} onPress={() => { setInviteDismissed(true); void roomRpc("accept_invite", {}, "").then(() => load()); }}>
                <Text style={styles.approveText}>اطلع المسرح</Text>
              </Pressable>
              <Pressable style={styles.declineBtn} onPress={() => { setInviteDismissed(true); void roomRpc("decline_invite").then(() => load()); }}>
                <Text style={styles.declineText}>مش دلوقتي</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {toast && (
        <View style={[styles.toast, { bottom: 24 + insets.bottom }]} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}

      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setMenuOpen(false)}>
          <View style={[styles.menu, { marginTop: insets.top + 56 }]}>
            <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); void copyLink(); }}>
              <DrawnIcon name="link-outline" size={20} color={colors.text} />
              <Text style={styles.menuText}>نسخ الرابط</Text>
            </Pressable>
            <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); report(); }}>
              <DrawnIcon name="flag-outline" size={20} color={colors.text} />
              <Text style={styles.menuText}>إبلاغ</Text>
            </Pressable>
            {st.qa && room?.status !== "ended" && (
              <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); setQaOpen(true); }}>
                <Ionicons name="help-circle-outline" size={20} color={colors.text} />
                <Text style={styles.menuText}>أسئلة الجمهور{questions.length ? ` (${questions.length})` : ""}</Text>
              </Pressable>
            )}
            {(isHost || isMod) && room?.status === "live" && (
              <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); void highlight(); }}>
                <DrawnIcon name="sparkles-outline" size={20} color={colors.text} />
                <Text style={styles.menuText}>علّم لحظة</Text>
              </Pressable>
            )}
            {(isHost || isMod) && room?.status !== "ended" && (
              <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); void openInvite(); }}>
                <Ionicons name="person-add-outline" size={20} color={colors.text} />
                <Text style={styles.menuText}>ادعو حد</Text>
              </Pressable>
            )}
            {(isHost || isMod) && joinReqs.length > 0 && (
              <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); setJoinOpen(true); }}>
                <Ionicons name="person-add-outline" size={20} color={colors.goldText} />
                <Text style={styles.menuText}>{`طلبات الانضمام (${joinReqs.length})`}</Text>
              </Pressable>
            )}
            {isHost && room?.status === "scheduled" && (
              <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); void startNow(); }}>
                <DrawnIcon name="play-circle-outline" size={20} color={colors.text} />
                <Text style={styles.menuText}>ابدأ الآن</Text>
              </Pressable>
            )}
            {(isHost || isMod) && room?.status !== "ended" && (
              <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); setRulesDraft(rulesText); setSettingsOpen(true); }}>
                <Ionicons name="settings-outline" size={20} color={colors.text} />
                <Text style={styles.menuText}>إعدادات الغرفة</Text>
              </Pressable>
            )}
            {isHost && room?.status !== "ended" && (
              <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); void cycleSlots(); }}>
                <DrawnIcon name="people-outline" size={20} color={colors.text} />
                <Text style={styles.menuText}>عدد المتحدثين: {room?.speaker_slots ?? 4}</Text>
              </Pressable>
            )}
            {isHost && room?.status !== "ended" && (
              <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); endCouncil(); }}>
                <Ionicons name="stop-circle-outline" size={20} color={colors.red} />
                <Text style={[styles.menuText, { color: colors.red }]}>إنهاء الجلسة</Text>
              </Pressable>
            )}
            {isHost && (
              <Pressable style={styles.menuItem} onPress={() => { setMenuOpen(false); deleteRoom(); }}>
                <DrawnIcon name="trash-outline" size={20} color={colors.red} />
                <Text style={[styles.menuText, { color: colors.red }]}>حذف الغرفة</Text>
              </Pressable>
            )}
          </View>
        </Pressable>
      </Modal>
      <Modal visible={settingsOpen} transparent animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setSettingsOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>إعدادات الغرفة</Text>
            <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 14 }}>
              <SettingChips label="مين يطلب الكلام" value={st.handPolicy} options={[["all", "الكل"], ["followers", "المتابعين"], ["friends", "الأصدقاء"], ["none", "مغلق"]]} onChange={(v) => void saveSettings({ handPolicy: v as RoomSettings["handPolicy"] })} />
              <SettingChips label="التعليقات" value={st.comments} options={[["open", "مفتوحة"], ["speakers", "للمتحدثين"], ["closed", "مقفولة"]]} onChange={(v) => void saveSettings({ comments: v as RoomSettings["comments"] })} />
              <SettingChips label="الحد الأقصى للحضور" value={String(st.maxAttendees)} options={[["0", "بدون حد"], ["50", "50"], ["100", "100"], ["500", "500"]]} onChange={(v) => void saveSettings({ maxAttendees: Number(v) })} />
              <SettingChips label="مدة كرسي الكلام" value={String(st.speakerLimit ?? 0)} options={[["0", "بدون حد"], ["3", "3 د"], ["5", "5 د"], ["10", "10 د"]]} onChange={(v) => void saveSettings({ speakerLimit: Number(v) })} />
              <SettingChips label="أقصى عدد متحدثين" value={String(room?.speaker_slots ?? 4)} options={[["2", "2"], ["4", "4"], ["8", "8"], ["12", "12"], ["20", "20"], ["30", "30"], ["50", "50"], ["100", "100"]]} onChange={(v) => { void supabase.from("majlis_rooms").update({ speaker_slots: Number(v) }).eq("id", roomId).then(() => load()); }} />
              <SettingChips label="مين يدخل الغرفة" value={room?.visibility === "private" ? "private" : st.joinPolicy ?? "all"} options={[["all", "الكل"], ["followers", "المتابعين بس"], ["private", "بدعوة بس"]]} onChange={(v) => { if (!isHost) return Alert.alert("للمضيف بس", "المضيف بس يغيّر الخصوصية."); void (async () => { await supabase.from("majlis_rooms").update({ visibility: v === "private" ? "private" : "public" }).eq("id", roomId); await saveSettings({ joinPolicy: v === "followers" ? "followers" : "all" }); await load(); })(); }} />
              <SettingSwitch label="وضع الأسئلة والأجوبة" value={!!st.qa} onChange={(v) => void saveSettings({ qa: v })} />
              <SettingSwitch label="قبول طلبات الكلام تلقائيًا" value={st.autoAccept} onChange={(v) => void saveSettings({ autoAccept: v })} />
              <SettingSwitch label="التفاعلات (إيموجي)" value={st.reactions} onChange={(v) => void saveSettings({ reactions: v })} />
              <SettingSwitch label="إيقاف دخول أعضاء جدد (قفل الغرفة)" value={st.locked} onChange={(v) => void saveSettings({ locked: v })} />
              <SettingSwitch label="الموافقة على الانضمام" value={approveJoin} onChange={(v) => void saveSettings({ approveJoin: v })} />
              <SettingSwitch label="السماح بالاستطلاعات" value={allowPolls} onChange={(v) => void saveSettings({ allowPolls: v })} />
              <SettingSwitch label="تثبيت القواعد أعلى المجلس" value={pinRules} onChange={(v) => void saveSettings({ pinRules: v })} />
              <View style={{ gap: 8 }}>
                <Text style={styles.setLabel}>قواعد المجلس</Text>
                <TextInput
                  value={rulesDraft}
                  onChangeText={setRulesDraft}
                  placeholder="اكتب قواعد المجلس اللي تظهر للأعضاء"
                  placeholderTextColor={colors.muted}
                  style={[styles.input, { minHeight: 90, textAlignVertical: "top" }]}
                  multiline
                  maxLength={600}
                />
                <Pressable style={styles.approveBtn} onPress={() => void saveRules()}>
                  <Text style={styles.approveText}>احفظ القواعد</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={pollOpen} transparent animationType="slide" onRequestClose={() => setPollOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setPollOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>استطلاع جديد</Text>
            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">
              <TextInput
                value={pollQ}
                onChangeText={setPollQ}
                placeholder="السؤال…"
                placeholderTextColor={colors.muted}
                style={styles.input}
                maxLength={300}
              />
              {pollOpts.map((o, i) => (
                <View key={i} style={{ flexDirection: "row-reverse", alignItems: "center", gap: 8 }}>
                  <TextInput
                    value={o}
                    onChangeText={(t) => setPollOpts((cur) => cur.map((x, j) => (j === i ? t : x)))}
                    placeholder={`الاختيار ${i + 1}`}
                    placeholderTextColor={colors.muted}
                    style={[styles.input, { flex: 1 }]}
                    maxLength={80}
                  />
                  {pollOpts.length > 2 && (
                    <Pressable onPress={() => setPollOpts((cur) => cur.filter((_, j) => j !== i))} hitSlop={8} accessibilityLabel="احذف الاختيار">
                      <Ionicons name="close-circle-outline" size={20} color={colors.muted} />
                    </Pressable>
                  )}
                </View>
              ))}
              {pollOpts.length < 6 && (
                <Pressable onPress={() => setPollOpts((cur) => [...cur, ""])} style={styles.pollAdd}>
                  <Ionicons name="add" size={16} color={colors.goldText} />
                  <Text style={styles.pollAddTx}>زوّد اختيار</Text>
                </Pressable>
              )}
              <View style={styles.setRow}>
                <Text style={styles.setLabel}>اختيار أكتر من واحد</Text>
                <Switch value={pollMulti} onValueChange={setPollMulti} trackColor={{ true: colors.gold, false: colors.surface3 }} thumbColor={colors.text} />
              </View>
              <Pressable style={[styles.approveBtn, pollBusy && { opacity: 0.6 }]} onPress={() => void publishPoll()} disabled={pollBusy}>
                <Text style={styles.approveText}>{pollBusy ? "بيتنشر…" : "انشر الاستطلاع"}</Text>
              </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={joinOpen} transparent animationType="slide" onRequestClose={() => setJoinOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setJoinOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>طلبات الانضمام</Text>
            <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 10 }}>
              {joinReqs.length === 0 && <Text style={styles.setLabel}>مفيش طلبات مستنية دلوقتي.</Text>}
              {joinReqs.map((r) => (
                <View key={r.user_id} style={styles.requestRow}>
                  <Text style={styles.requestName}>{r.name}</Text>
                  <Pressable style={styles.approveBtn} onPress={() => void decide(r, true)}>
                    <Text style={styles.approveText}>اسمح</Text>
                  </Pressable>
                  <Pressable style={styles.declineBtn} onPress={() => void decide(r, false)}>
                    <Text style={styles.declineText}>اعتذر</Text>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={qaOpen} transparent animationType="slide" onRequestClose={() => setQaOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setQaOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>أسئلة الجمهور</Text>
            <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 10 }}>
              {questions.length === 0 && <Text style={styles.setLabel}>لسه مفيش أسئلة. اسأل أنت.</Text>}
              {[...questions].sort((a, b) => (b.picked_at ? 1 : 0) - (a.picked_at ? 1 : 0) || b.votes - a.votes).map((q) => (
                <View key={q.id} style={[styles.setRow, { flexDirection: "column", alignItems: "stretch", gap: 6, borderWidth: q.picked_at ? 1 : 0, borderColor: colors.gold ?? colors.text, borderRadius: 12, padding: 8 }]}>
                  {!!q.picked_at && <Text style={[styles.setLabel, { fontWeight: "bold" }]}>السؤال الحالي</Text>}
                  <Text style={styles.setLabel}>{q.body}</Text>
                  <View style={{ flexDirection: "row-reverse", gap: 10, alignItems: "center" }}>
                    <Pressable onPress={() => void qAct("vote", q.id)} style={[styles.setChip, myVotes[q.id] && styles.setChipOn]}>
                      <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 4 }}><Ionicons name="chevron-up" size={14} color={colors.text} /><Text style={styles.setChipText}>{q.votes}</Text></View>
                    </Pressable>
                    {(isHost || isMod) && (
                      <>
                        <Pressable onPress={() => void qAct(q.picked_at ? "unpick" : "pick", q.id)} style={styles.setChip}><Text style={styles.setChipText}>{q.picked_at ? "ارجّعه" : "اختار"}</Text></Pressable>
                        <Pressable onPress={() => void qAct("done", q.id)} style={styles.setChip}><Text style={styles.setChipText}>خلّص</Text></Pressable>
                        <Pressable onPress={() => void qAct("hide", q.id)} style={styles.setChip}><Text style={styles.setChipText}>اخفي</Text></Pressable>
                      </>
                    )}
                  </View>
                </View>
              ))}
            </ScrollView>
            <View style={{ flexDirection: "row-reverse", gap: 8, marginTop: 10 }}>
              <TextInput style={[styles.setLabel, { flex: 1, borderWidth: 1, borderColor: colors.border ?? "#444", borderRadius: 12, paddingHorizontal: 10, color: colors.text }]} value={qDraft} onChangeText={setQDraft} placeholder="اكتب سؤالك" placeholderTextColor={colors.muted} maxLength={280} textAlign="right" />
              <Pressable onPress={() => void sendQuestion()} style={styles.setChipOn}><Text style={[styles.setChipText, { color: colors.ink, fontWeight: "bold", padding: 10 }]}>ابعت</Text></Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
      <Modal visible={inviteOpen} transparent animationType="slide" onRequestClose={() => setInviteOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setInviteOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>ادعو للمجلس</Text>
            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8 }}>
              {invitable.length === 0 && <Text style={styles.setLabel}>مفيش متابعين أو متابَعين تدعوهم لسه.</Text>}
              {invitable.map((u) => (
                <View key={u.id} style={styles.setRow}>
                  <Pressable disabled={!!invited[u.id]} onPress={() => void sendInvite(u.id)} style={[styles.setChip, invited[u.id] && styles.setChipOn]}>
                    <Text style={styles.setChipText}>{invited[u.id] ? "اتبعتت" : "ادعو"}</Text>
                  </Pressable>
                  <Text style={styles.setLabel}>{u.name}</Text>
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Composer */}
      {joinPending ? (
        <View style={styles.pendingBar}>
          <Ionicons name="lock-closed-outline" size={16} color={colors.muted} />
          <Text style={styles.pendingBarTx}>الكتابة بتفتح بعد موافقة المضيف</Text>
        </View>
      ) : (
      <>
      {!!mentionList.length && (
        <View style={styles.mentionBox}>
          {mentionList.map((u) => (
            <Pressable key={u.id} style={styles.mentionRow} onPress={() => pickMention(u)}>
              <Text style={styles.mentionName}>{u.display_name ?? u.username}</Text>
              <Text style={styles.mentionHandle}>@{u.username}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <View style={styles.composer}>
        <TextInput
          value={draft}
          onChangeText={(t) => {
            setDraft(t);
            const m = t.match(/@([A-Za-z0-9_]{0,30})$/);
            if (!m) {
              setMentionList([]);
              return;
            }
            const seq = ++mentionSeq;
            setTimeout(async () => {
              const { data } = await supabase
                .from("profiles")
                .select("id, username, display_name")
                .or(`username.ilike.${escapeLike(m[1])}%,display_name.ilike.${escapeLike(m[1])}%`)
                .limit(5);
              if (seq !== mentionSeq) return;
              setMentionList((data ?? []) as { id: string; username: string | null; display_name: string | null }[]);
            }, 250);
          }}
          placeholder="اتكلم في المجلس… و @ لمنشن"
          placeholderTextColor={colors.muted}
          style={styles.input}
          multiline
        />
        <Pressable onPress={sendComment} style={styles.sendBtn}>
          <Ionicons name="send" size={18} color={colors.ink} />
        </Pressable>
      </View>
      </>
      )}

      {/* Summary modal */}
      {summaryOpen && (
        <View style={styles.summaryBackdrop}>
          <View style={styles.summarySheet}>
            <Text style={styles.sheetTitle}>ملخص المجلس</Text>
            <TextInput
              value={summaryText}
              onChangeText={setSummaryText}
              placeholder="أهم اللي اتقال في المجلس…"
              placeholderTextColor={colors.muted}
              style={[styles.input, { minHeight: 110, textAlignVertical: "top" }]}
              multiline
            />
            <Pressable style={styles.summaryBtn} onPress={publishSummary}>
              <Text style={styles.summaryBtnText}>انشر الملخص</Text>
            </Pressable>
            <Pressable onPress={() => setSummaryOpen(false)}>
              <Text style={styles.cancel}>إلغاء</Text>
            </Pressable>
          </View>
        </View>
      )}
    </KeyboardAvoid>
  );
}

const reactStyles = {
  reactBar: { position: "absolute" as const, right: 10, bottom: 90, gap: 6, alignItems: "center" as const },
  reactBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center" as const, justifyContent: "center" as const, backgroundColor: "rgba(0,0,0,0.45)" },
  floater: { position: "absolute" as const, bottom: 140, fontSize: 30 },
};
function SettingChips({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.sectionLabel}>{label}</Text>
      <View style={{ flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 }}>
        {options.map(([k, t]) => (
          <Pressable key={k} onPress={() => onChange(k)} style={[styles.setChip, value === k && styles.setChipOn]}>
            <Text style={[styles.setChipText, value === k && { color: colors.ink, fontWeight: "bold" }]}>{t}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
function SettingSwitch({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.setRow}>
      <Switch value={value} onValueChange={onChange} />
      <Text style={styles.setLabel}>{label}</Text>
    </View>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  audioOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, backgroundColor: "#000" },
  ...reactStyles,
  screen: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" },
  iconBtn: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  linkBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 48 },
  toast: { position: "absolute", alignSelf: "center", backgroundColor: colors.gold, paddingHorizontal: 18, minHeight: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", zIndex: 30 },
  toastText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 13 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "flex-start", paddingHorizontal: 16 },
  menu: { backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, minWidth: 220, paddingVertical: 6 },
  menuItem: { flexDirection: "row-reverse", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 16 },
  sheetBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 18, gap: 12 },
  setChip: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16, borderRadius: 999, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
  setChipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  setChipText: { color: colors.text, fontSize: 13 },
  setRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", minHeight: 56 },
  setLabel: { color: colors.text, fontSize: 15, flex: 1, textAlign: "right" },
  statsBox: { backgroundColor: colors.surface, borderRadius: 20, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.border },
  statsRow: { flexDirection: "row-reverse", justifyContent: "space-between" },
  stat: { alignItems: "center", flex: 1 },
  statNum: { color: colors.goldText, fontSize: 22, fontWeight: "800" },
  statLbl: { color: colors.muted, fontSize: 12 },
  menuText: { color: colors.text, fontSize: 15, fontFamily: "Cairo_600SemiBold", textAlign: "right", flex: 1 },
  topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 10, padding: 16, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  title: { color: colors.text, fontSize: 21, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  sub: { color: colors.red, fontSize: 11, textAlign: "right" },
  sectionLabel: { color: colors.muted, fontSize: 15, fontFamily: "Cairo_700Bold", textAlign: "right", marginTop: 6 },
  stage: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 20, paddingVertical: 8, minHeight: 100, justifyContent: "flex-start" },
  speakerWrap: { alignItems: "center", gap: 4 },
  speakerRing: { borderWidth: 2, borderColor: colors.goldText, borderRadius: 40, padding: 3 },
  speakerRole: { color: colors.muted, fontSize: 13, fontFamily: "Cairo_600SemiBold" },
  timer: { color: colors.goldText, fontSize: 10, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  audience: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 10, paddingVertical: 6 },
  raiseBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.gold, minHeight: 56, borderRadius: 999 },
  raiseText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 14 },
  requestsBox: { backgroundColor: colors.surface, borderRadius: 20, padding: 14, gap: 10, borderWidth: 1, borderColor: colors.border },
  requestRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  requestName: { color: colors.text, fontSize: 12, flex: 1, textAlign: "right" },
  approveBtn: { backgroundColor: colors.gold, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  approveText: { color: colors.ink, fontSize: 11, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  declineBtn: { backgroundColor: colors.surface3, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  declineText: { color: colors.muted, fontSize: 11 },
  pinnedBox: { backgroundColor: colors.surface2, borderRadius: 14, padding: 12, borderLeftWidth: 3, borderLeftColor: colors.goldText, gap: 4 },
  waitBox: { marginHorizontal: 16, marginTop: 8, padding: 16, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 6, alignItems: "center" },
  waitTitle: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 15, textAlign: "center" },
  waitBody: { color: colors.muted, fontSize: 12, textAlign: "center", lineHeight: 18 },
  rulesBox: { backgroundColor: colors.surface2, borderRadius: 14, padding: 12, borderLeftWidth: 3, borderLeftColor: colors.goldText, gap: 6 },
  rulesTitle: { color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold", textAlign: "right" },
  rulesBody: { color: colors.text, fontSize: 13, textAlign: "right", lineHeight: 20 },
  pollAdd: { flexDirection: "row-reverse", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: colors.surface2 },
  pollAddTx: { color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold" },
  pollCard: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 },
  pollQ: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", textAlign: "right" },
  pollOpt: { borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2, overflow: "hidden", padding: 10 },
  pollBar: { position: "absolute", top: 0, bottom: 0, right: 0, backgroundColor: colors.surface3 },
  pollOptTx: { color: colors.muted, fontSize: 13, textAlign: "right", flexShrink: 1 },
  pollPct: { color: colors.muted, fontSize: 12, marginLeft: 8 },
  pollMeta: { color: colors.muted, fontSize: 11, textAlign: "right" },
  pollClose: { color: colors.red, fontSize: 11 },
  pendingBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 14, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  pendingBarTx: { color: colors.muted, fontSize: 12 },
  pinnedLabel: { color: colors.goldText, fontSize: 11, textAlign: "right" },
  pinnedBody: { color: colors.text, fontSize: 13, textAlign: "right" },
  comment: { backgroundColor: colors.surface, borderRadius: 14, padding: 12, gap: 6, borderWidth: 1, borderColor: colors.border },
  commentBody: { color: colors.text, fontSize: 16, textAlign: "right" },
  commentMeta: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  applauseBtn: { backgroundColor: colors.surface3, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  applauseText: { color: colors.text, fontSize: 11 },
  pinnedTag: { color: colors.goldText, fontSize: 10 },
  summaryCard: { backgroundColor: "rgba(240,201,90,0.12)", borderRadius: 16, padding: 14, gap: 6, borderWidth: 1, borderColor: colors.goldText },
  summaryLabel: { color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  summaryBody: { color: colors.text, fontSize: 16, textAlign: "right" },
  summaryBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.gold, height: 48, borderRadius: 999 },
  summaryBtnText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  composer: { flexDirection: "row-reverse", alignItems: "center", gap: 8, padding: 12, borderTopWidth: 0.5, borderTopColor: colors.border },
  input: { flex: 1, backgroundColor: colors.surface2, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, color: colors.text, textAlign: "right" },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  summaryBackdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.8)", justifyContent: "center", padding: 24 },
  summarySheet: { backgroundColor: colors.surface2, borderRadius: 22, padding: 20, gap: 12 },
  sheetTitle: { color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  cancel: { color: colors.muted, textAlign: "center", fontSize: 13 },
  empty: { color: colors.muted, fontSize: 12, textAlign: "center", flex: 1 },
  error: { color: colors.red, fontSize: 12, textAlign: "center", padding: 8 },
  voiceBanner: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.gold, borderRadius: 14, minHeight: 56 },
  voiceBannerText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 13.5 },
  voiceLink: { color: colors.goldText, fontSize: 11.5, textAlign: "center" },
  deleteBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, borderWidth: 1, borderColor: colors.red, paddingVertical: 10, marginTop: 8 },
  deleteBtnText: { color: colors.red, fontSize: 12.5, fontWeight: "800" },
  mentionBox: { backgroundColor: colors.surface, marginHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.border, overflow: "hidden", marginBottom: 4 },
  mentionRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9 },
  mentionName: { color: colors.text, fontSize: 12.5, flex: 1, textAlign: "right" },
  mentionHandle: { color: colors.muted, fontSize: 11 },
})));

