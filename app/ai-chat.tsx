import { publicMediaUrl, useMediaVersion } from "@/lib/media";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { IText } from "@/components/app-icon";
import { View, Text, StyleSheet, TextInput, FlatList, RefreshControl, ActivityIndicator, Image, Animated, I18nManager, Modal } from "react-native";
import { KeyboardAvoid } from "@/components/keyboard-avoid";
import * as MediaLibrary from "expo-media-library/legacy";
import { showSnack } from "@/lib/dialog";
import * as Clipboard from "expo-clipboard";
import { ActionSheet, type SheetSection, type SheetItem } from "@/components/action-sheet";
import * as legacyFs from "expo-file-system/legacy";
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync } from "expo-audio";
import { reportCrash } from "@/lib/crash-report";
import { ChatVideo } from "@/components/chat-video";
import { pickImage, pickVideo, pickFile, uploadDmMedia, type PickedMedia } from "@/lib/media";
import { invokeChain } from "@/lib/fn-chain";
import { playUiSound } from "@/lib/ui-sounds";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable } from "@/components/sound-pressable";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { VoiceNote } from "@/components/voice-note";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { speakTts, stopTts, getTtsVoice, setTtsVoice, type TtsVoice } from "@/lib/tts";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { submitJob, watchJobs, kick, lastContext, CHAT_HANDOFF_MS, isPlaceholder, detectMedia, isMediaComplaint, claimsGeneration, guessMediaFromText, stripMd, type JobsClient, type JobRow } from "@/lib/ai-jobs";

type Msg = { role: "user" | "assistant"; content: string; files?: { name: string; kind: string }[]; img?: string; video?: string; voice?: { path: string; dur?: number } };
type Att = { uri: string; name: string; mime: string; kind: "image" | "video" | "audio" | "file"; size?: number };
const MAX_BYTES = 15 * 1024 * 1024;
const kindIcon = (k: string) => (k === "image" ? "image-outline" : k === "video" ? "videocam-outline" : k === "audio" ? "mic-outline" : "document-outline") as React.ComponentProps<typeof Ionicons>["name"];
const IMG_INTENT = /(ارسم|ارسملي|ولّد|ولد|صمم|اعمل|اعملي|سوي|generate|draw|create|make)[^\n]{0,24}(صورة|صوره|صور|رسمة|لوجو|شعار|image|picture|logo|poster|photo)/i;

const VID_INTENT = /(اعمل|اعملي|اعملّي|سوي|سوّي|ولّد|ولد|صمم|عايز|عاوز|عايزة|هات|جيب|محتاج|أريد|اريد|ابغى|generate|create|make|i want|give me)[^\n]{0,30}(فيديو|فديو|مقطع|clip|video)/i;

// chat-media بقى بكت خاص: الميديا بتتخزّن كمسار (أو رابط خارجي) والتطبيق بيوقّعه عند العرض
const persistable = (m: Msg): Msg => ({ role: m.role, content: m.content, files: m.files, img: m.img, video: m.video, voice: m.voice });
/** أي فشل في المساعد بيتسجل على السيرفر (phase=ai) عشان نشوفه من بلاغات الجهاز بالأرقام. */
function logAi(step: string, e?: unknown) {
  const msg = e === undefined ? step : `${step}: ${String((e as Error)?.message ?? e)}`.slice(0, 300);
  void reportCrash({ phase: "ai", message: `ai: ${msg}` }).catch(() => undefined);
}

async function errText(e: unknown): Promise<string> {
  let m = "المساعد مش متاح دلوقتي. جرّب بعد شوية.";
  try {
    const ctx = (e as { context?: Response })?.context;
    const j = ctx && typeof ctx.json === "function" ? await ctx.json() : null;
    if (j?.error && typeof j.error === "string") m = j.error;
  } catch { /* نفضل على الرسالة العامة */ }
  if ((e as Error)?.message === "ai-timeout") m = "الرد اتأخر جدًا ومجاش. جرّب تبعت تاني، ولو فضل كده اطفي التطبيق وافتحه من جديد.";
  if ((e as Error)?.message === "no-media-claim") m = "المساعد مقدرش يبدأ التوليد من الطلب ده. اكتب بالظبط إيه الصورة أو الفيديو اللي عايزه.";
  return m;
}
/** مساعد ونس الذكي — بيمر على Edge Function «ai-chat» عشان المفتاح يفضل على السيرفر. */
export default function AiChat() {
  useMediaVersion();
  useThemeContext();
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const list = useRef<FlatList<Msg>>(null);
  const [atts, setAtts] = useState<Att[]>([]);
  const [tray, setTray] = useState(false);
  const [imgMode, setImgMode] = useState(false);
  const [vidMode, setVidMode] = useState(false);
  const [waitMsg, setWaitMsg] = useState<string | null>(null);
  const [rec, setRec] = useState(false);
  const [sel, setSel] = useState<Msg | null>(null);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  // وضع الكلام: تسجيل → تفريغ → إرسال → رد منطوق (نفس البنية الموجودة: transcribe + ai-tts)
  const [voiceMode, setVoiceMode] = useState(false);
  const [vm, setVm] = useState<"idle" | "rec" | "stt" | "think" | "speak">("idle");
  // سطر تشخيص ظاهر على الشاشة في وضع الكلام: أي خطوة بتوقف الحلقة بالأرقام
  const [vmDbg, setVmDbg] = useState<string>("");
  const vmRef = useRef<"idle" | "rec" | "stt" | "think" | "speak">("idle");
  vmRef.current = vm;
  const vlog = useCallback((m: string) => {
    const line = `${new Date().toISOString().slice(11, 19)} ${m}`;
    setVmDbg(line);
    logAi(`vm ${line}`);
  }, []);
  async function uploadVoice(uri: string, mime?: string): Promise<{ path: string } | undefined> {
    try {
      const { data: au } = await supabase.auth.getUser();
      if (!au.user) return undefined;
      const path = await uploadDmMedia(au.user.id, { uri, name: `voice-${Date.now()}.m4a`, mime: mime || "audio/mp4", kind: "audio" } as PickedMedia);
      return { path };
    } catch { return undefined; }
  }
  async function speakReply(txt: string) {
    setVm("speak");
    const t = Date.now();
    // مفيش انتظار بلا نهاية: لو الصوت ماشتغلش أو ماخلصش، بنرجع idle بعد ٢٥ ثانية
    const ok = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 25000);
      void speakTts(stripMd(txt), () => { clearTimeout(timer); resolve(true); })
        .then((started) => { if (!started) { clearTimeout(timer); resolve(false); } })
        .catch(() => { clearTimeout(timer); resolve(false); });
    });
    vlog(`tts ${Date.now() - t}ms ${ok ? "ok" : "fail"}`);
    setVm("idle");
  }
  async function voiceTurn(uri: string) {
    setBusy(true);
    const t0 = Date.now();
    try {
      setVm("stt"); setNotice("بيفرّغ التسجيل…"); vlog("up start");
      const v = await uploadVoice(uri);
      if (!v) throw new Error("upload");
      vlog(`up ok ${Date.now() - t0}ms`);
      const tS = Date.now();
      const r = await invokeChain(["transcribe", "ai-stt2"], { path: v.path });
      const said = (r?.text ?? "").trim();
      vlog(`stt ${Date.now() - tS}ms len=${said.length}${(r as { silent?: boolean } | null)?.silent ? " silent" : ""}`);
      if (!said) { logAi("stt-empty"); setNotice("مقدرتش أسمع كلام واضح في التسجيل. جرّب تاني."); setVm("idle"); setBusy(false); return; }
      setNotice(null); setVm("think"); setBusy(false);
      const tR = Date.now();
      await send(said, v);
      vlog(`send done ${Date.now() - tR}ms vm=${vmRef.current}`);
    } catch (e) {
      logAi("voice-turn", e);
      vlog(`err ${String((e as Error)?.message ?? e).slice(0, 40)}`);
      setNotice("التسجيل مش وصل. جرّب تاني."); setVm("idle"); setBusy(false);
    }
  }
  function addAtt(m: PickedMedia | null, kind: Att["kind"]) {
    if (!m) return;
    if ((m.size ?? 0) > MAX_BYTES) { setNotice("الملف كبير. ابعت ملف أصغر من 15 ميجا."); return; }
    setNotice(null); setTray(false);
    setAtts((a) => [...a, { uri: m.uri, name: m.name, mime: m.mime, kind, size: m.size }].slice(0, 4));
  }
  async function toggleRec() {
    try {
      if (!rec) {
        const p = await requestRecordingPermissionsAsync();
        if (!p.granted) { setNotice("اسمح بالميكروفون عشان تسجّل فويس."); return; }
        await recorder.prepareToRecordAsync(); recorder.record(); setRec(true); setNotice(null); setVm("rec");
      } else {
        await recorder.stop(); setRec(false); setVm("idle");
        const uri = recorder.uri;
        if (!uri) return;
        if (voiceMode) { await voiceTurn(uri); return; }
        addAtt({ uri, name: "voice.m4a", mime: "audio/mp4", kind: "audio" } as PickedMedia, "audio");
      }
    } catch { setRec(false); setVm("idle"); setNotice("التسجيل مش شغّال دلوقتي."); }
  }
  // محادثات المساعد محفوظة في Supabase (جدول ai_chats، RLS للمالك). المحادثة القديمة اللي على الجهاز بتتنقل مرة واحدة.
  type ChatRow = { id: string; title: string; updated_at: string; pinned: boolean };
  const [chats, setChats] = useState<ChatRow[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const chatIdRef = useRef<string | null>(null);
  chatIdRef.current = chatId;
  const insets = useSafeAreaInsets();
  const [viewImg, setViewImg] = useState<string | null>(null);
  async function saveMedia(src: string, ext: string) {
    const netRe = /network|resolve host|offline|timed? ?out|connect|internet|unreachable|failed to fetch/i;
    let stage = "perm";
    try {
      // الكتابة في المعرض مش بتحتاج إذن على أندرويد 10+؛ لو الإذن اترفض نجرّب الحفظ برضه وبنبلّغ لو فشل فعلًا
      await MediaLibrary.requestPermissionsAsync(true).catch(() => null);
      stage = "download";
      let local = src;
      if (/^https?:/i.test(src)) {
        const dest = `${legacyFs.cacheDirectory}wanas-ai-${Date.now()}.${ext}`;
        const r = await legacyFs.downloadAsync(src, dest);
        if (r.status !== 200) throw new Error("download " + r.status);
        local = r.uri;
      } else if (src.startsWith("data:")) {
        local = `${legacyFs.cacheDirectory}wanas-ai-${Date.now()}.${ext}`;
        await legacyFs.writeAsStringAsync(local, src.split(",")[1] ?? "", { encoding: "base64" });
      }
      stage = "save";
      try { await MediaLibrary.saveToLibraryAsync(local); }
      catch { await MediaLibrary.createAssetAsync(local); }
      showSnack(String.fromCharCode(0x62a, 0x645, 32, 0x627, 0x644, 0x62a, 0x62d, 0x645, 0x64a, 0x644));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      void reportCrash({ phase: "launch", message: `ai-save ${stage}: ${msg}`.slice(0, 300) });
      showSnack(stage === "download" && netRe.test(msg) ? "تعذّر الحفظ، جرّب تاني" : "حصلت مشكلة، جرّب تاني");
    }
  }
  const [panel, setPanel] = useState(false);
  const [ttsVoice, setTtsVoiceSt] = useState<TtsVoice>("f");
  const [speaking, setSpeaking] = useState<Msg | null>(null);
  useEffect(() => { void getTtsVoice().then(setTtsVoiceSt); return () => { void stopTts(); }; }, []);
  async function toggleSpeak(m: Msg) {
    if (speaking === m) { await stopTts(); setSpeaking(null); return; }
    setSpeaking(m);
    const ok = await speakTts(stripMd(m.content), () => setSpeaking(null));
    if (!ok) { setSpeaking(null); setNotice("القراءة الصوتية مش متاحة دلوقتي. جرّب بعد شوية."); }
  }
  const [delId, setDelId] = useState<string | null>(null);
  const loaded = useRef(false);
  const dirty = useRef(false);
  const slide = useRef(new Animated.Value(0)).current;
  const strip = (m: Msg): Msg => ({ role: m.role, content: m.voice ? `${m.content} (رسالة صوتية)` : m.img ? `${m.content} (صورة)` : m.video ? `${m.content} (فيديو)` : m.content, files: m.files });
  const refreshChats = React.useCallback(async () => {
    const { data } = await supabase.from("ai_chats").select("id, title, updated_at, pinned").order("pinned", { ascending: false }).order("updated_at", { ascending: false }).limit(60);
    setChats((data ?? []) as ChatRow[]);
    return (data ?? []) as ChatRow[];
  }, []);
  React.useEffect(() => {
    void (async () => {
      try {
        const rows = await refreshChats();
        const { data: au } = await supabase.auth.getUser();
        const old = await AsyncStorage.getItem("wanas:ai-chat").catch(() => null);
        let legacy: Msg[] = [];
        if (old) try { legacy = JSON.parse(old) as Msg[]; } catch { legacy = []; }
        if (legacy.length && au.user) {
          const first = legacy.find((m) => m.role === "user")?.content ?? "محادثة قديمة";
          const ins = await supabase.from("ai_chats").insert({ user_id: au.user.id, title: first.slice(0, 40), messages: legacy.slice(-40).map(strip) }).select("id").single();
          if (!ins.error) { await AsyncStorage.removeItem("wanas:ai-chat").catch(() => undefined); await refreshChats(); }
        }
        void rows;
        // رجعنا للشاشة وفي مهمة شغّالة: نفتح محادثتها ونكمّل المراقبة
        const { data: act } = await supabase.from("ai_jobs").select("chat_id, created_at").in("status", ["queued", "running"]).order("created_at", { ascending: false }).limit(1);
        const a0 = (act ?? [])[0] as { chat_id: string; created_at: string } | undefined;
        if (a0 && Date.now() - new Date(a0.created_at).getTime() < 15 * 60 * 1000 && !chatIdRef.current) void openChatRef.current(a0.chat_id);
      } catch { /* مفيش نت: نبدأ محادثة جديدة */ }
      loaded.current = true;
    })();
  }, [refreshChats]);
  React.useEffect(() => {
    if (!loaded.current || !dirty.current || !msgs.length) return;
    const t = setTimeout(() => {
      void (async () => {
        const payload = msgs.slice(-40).map(persistable);
        if (chatId) { await supabase.from("ai_chats").update({ messages: payload, updated_at: new Date().toISOString() }).eq("id", chatId); }
        else {
          const { data: au } = await supabase.auth.getUser(); if (!au.user) return;
          const first = msgs.find((m) => m.role === "user")?.content ?? "محادثة";
          const ins = await supabase.from("ai_chats").insert({ user_id: au.user.id, title: first.slice(0, 40), messages: payload }).select("id").single();
          if (!ins.error && ins.data) setChatId(ins.data.id as string);
        }
        dirty.current = false; void refreshChats();
      })();
    }, 600);
    return () => clearTimeout(t);
  }, [msgs, chatId, refreshChats]);
  // مراقبة مهام المحادثة (ai_jobs): بتشتغل لما نبدأ مهمة أو نرجع للشاشة ولسه فيه مهمة شغّالة
  const tracked = useRef<Set<string>>(new Set());
  const watchRun = useRef(0);
  const jc = supabase as unknown as JobsClient;
  const reloadChat = React.useCallback(async (cid: string) => {
    const { data } = await supabase.from("ai_chats").select("messages").eq("id", cid).maybeSingle();
    if (cid !== chatIdRef.current || !data) return;
    dirty.current = false; setMsgs((data.messages as Msg[] | undefined) ?? []);
    setTimeout(() => list.current?.scrollToEnd({ animated: true }), 80);
  }, []);
  const watch = React.useCallback((cid: string) => {
    const run = ++watchRun.current;
    setBusy(true);
    void watchJobs(jc, cid, {
      tracked: tracked.current,
      isCancelled: () => run !== watchRun.current || chatIdRef.current !== cid,
      onFinished: async (j: JobRow) => {
        if (j.status === "failed") setNotice("المساعد مش متاح دلوقتي. جرّب بعد شوية.");
        else await reloadChat(cid);
      },
    }).then((r) => { if (r !== "cancelled") { setBusy(false); setWaitMsg(null); } });
  }, [jc, reloadChat]);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    const cid = chatIdRef.current; if (!cid) return;
    setRefreshing(true);
    try { await reloadChat(cid); const { data: js } = await supabase.from("ai_jobs").select("id, kind, status, created_at").eq("chat_id", cid).in("status", ["queued", "running"]).limit(5); (js ?? []).forEach((j) => { tracked.current.add(j.id as string); kick(jc, j.id as string); }); if ((js ?? []).length) watch(cid); } finally { setRefreshing(false); }
  };
  const setMsgsTracked = (v: Msg[]) => { dirty.current = true; setMsgs(v); };
  function openPanel(open: boolean) {
    if (open) { setPanel(true); void refreshChats(); }
    Animated.timing(slide, { toValue: open ? 1 : 0, duration: 220, useNativeDriver: true }).start(() => { if (!open) setPanel(false); });
  }
  const openChatRef = useRef<(id: string) => Promise<void>>(async () => undefined);
  async function openChat(id: string) {
    const { data } = await supabase.from("ai_chats").select("messages").eq("id", id).maybeSingle();
    dirty.current = false; setChatId(id); chatIdRef.current = id; setMsgs(((data?.messages as Msg[] | undefined) ?? [])); setNotice(null); openPanel(false);
    setBusy(false); setWaitMsg(null); watchRun.current++;
    // لو فيه مهمة شغّالة للمحادثة دي نرجّع حالة التحميل ونكمّل المراقبة
    void (async () => {
      try {
        const { data: js } = await supabase.from("ai_jobs").select("id, kind, status, created_at").eq("chat_id", id).in("status", ["queued", "running"]).order("created_at", { ascending: false }).limit(5);
        const act = ((js ?? []) as Pick<JobRow, "id" | "kind" | "status" | "created_at">[]).filter((j) => Date.now() - new Date(j.created_at).getTime() < 15 * 60 * 1000);
        if (!act.length || chatIdRef.current !== id) return;
        act.forEach((j) => { tracked.current.add(j.id); kick(jc, j.id); });
        if (act.some((j) => j.kind === "video")) setWaitMsg("بيتولّد الفيديو… ممكن ياخد من دقيقة لدقيقتين");
        watch(id);
      } catch { /* مفيش نت */ }
    })();
  }
  openChatRef.current = openChat;
  function newChat() { watchRun.current++; dirty.current = false; setChatId(null); chatIdRef.current = null; setMsgs([]); setNotice(null); setBusy(false); setWaitMsg(null); openPanel(false); }
  async function togglePin(c: ChatRow) {
    await supabase.from("ai_chats").update({ pinned: !c.pinned }).eq("id", c.id);
    void refreshChats();
  }
  async function deleteChat(id: string) {
    if (delId !== id) { setDelId(id); return; }
    setDelId(null);
    await supabase.from("ai_chats").delete().eq("id", id);
    if (id === chatId) { dirty.current = false; setChatId(null); setMsgs([]); }
    void refreshChats();
  }

  async function ensureChat(next: Msg[]): Promise<string | null> {
    const payload = next.slice(-40).map(persistable);
    if (chatId) { await supabase.from("ai_chats").update({ messages: payload, updated_at: new Date().toISOString() }).eq("id", chatId); return chatId; }
    const { data: au } = await supabase.auth.getUser(); if (!au.user) return null;
    const first = next.find((m) => m.role === "user")?.content ?? "محادثة";
    const ins = await supabase.from("ai_chats").insert({ user_id: au.user.id, title: first.slice(0, 40), messages: payload }).select("id").single();
    if (ins.error || !ins.data) return null;
    setChatId(ins.data.id as string); chatIdRef.current = ins.data.id as string; void refreshChats();
    return ins.data.id as string;
  }

  async function copyMsg(m: Msg) {
    setSel(null);
    await Clipboard.setStringAsync(m.role === "assistant" ? stripMd(m.content) : m.content);
    showSnack("اتنسخت الرسالة");
  }
  function startEditMsg(m: Msg) {
    const i = msgs.indexOf(m);
    setSel(null);
    if (i < 0 || busy) return;
    setEditIdx(i); setText(m.content); setAtts([]); setNotice(null);
  }
  function selSections(m: Msg): SheetSection[] {
    const items: SheetItem[] = [{ key: "copy", label: "نسخ الرسالة كلها", icon: "copy-outline", hint: "النص كامل من غير تحديد", onPress: () => void copyMsg(m) }];
    if (m.role === "user" && !m.files?.length && !busy) items.push({ key: "edit", label: "تعديل الرسالة", icon: "create-outline", hint: "هنبعتها تاني ونعيد الرد من هنا", onPress: () => startEditMsg(m) });
    return [{ key: "main", items }];
  }
  async function send(override?: string, voiceRef?: { path: string }) {
    const raw = (override ?? text).trim();
    if ((!raw && !atts.length && !voiceRef) || busy || rec) return;
    const t = raw || "حلّل المرفق ده وقولي إيه فيه.";
    // شكوى «فين الصورة؟»: نعيد آخر طلب صورة/فيديو بدل ما نسأل الموديل
    let promptT = t; let det = !atts.length ? detectMedia(t) : null;
    if (!atts.length && isMediaComplaint(t)) {
      const prev = [...msgs].reverse().find((m) => m.role === "user" && (detectMedia(m.content) || guessMediaFromText(m.content)));
      if (prev) { promptT = prev.content; det = detectMedia(prev.content) ?? guessMediaFromText(prev.content); }
    }
    const wantImage = !atts.length && (imgMode || det === "image");
    const wantVideo = (vidMode || det === "video") && !atts.length;
    const sent = atts;
    const base = editIdx != null ? msgs.slice(0, editIdx) : msgs;
    // الفويس بيتبعت رسالة صوتية حقيقية فوق السحابة، مش مرفق ملف
    let voice = voiceRef;
    let kept = sent;
    if (!voice) {
      const aud = sent.find((a) => a.kind === "audio");
      if (aud) {
        voice = await uploadVoice(aud.uri, aud.mime);
        if (voice) kept = sent.filter((a) => a !== aud);
      }
    }
    const next: Msg[] = [...base, { role: "user", content: t, files: kept.map((a) => ({ name: a.name, kind: a.kind })), voice }];
    setEditIdx(null);
    setMsgsTracked(next); setText(""); setAtts([]); setImgMode(false); setVidMode(false); setTray(false); setBusy(true); setNotice(null);
    try { playUiSound("send"); } catch { /* الصوت مش متاح */ }
    if (wantVideo || wantImage) {
      // التوليد بيتم على السيرفر (ai_jobs): نتيجته بتتحفظ في المحادثة حتى لو التطبيق اتقفل
      const kind = wantVideo ? "video" : "image";
      const cid = await ensureChat(next);
      if (!cid) { setBusy(false); setNotice("المساعد مش متاح دلوقتي. جرّب بعد شوية."); return; }
      if (kind === "video") setWaitMsg("بيتولّد الفيديو… ممكن ياخد من دقيقة لدقيقتين");
      try {
        const id = await submitJob(jc, { chatId: cid, kind, prompt: promptT, context: next.map(strip) });
        tracked.current.add(id);
        watch(cid);
      } catch (e) { setBusy(false); setWaitMsg(null); setNotice(await errText(e)); }
      return;
    }
    try {
      const attachments = [];
      for (const a of sent) attachments.push({ name: a.name, mime: a.mime, data: await legacyFs.readAsStringAsync(a.uri, { encoding: "base64" }) });
      const direct = supabase.functions.invoke("ai-chat", { body: { messages: next.map((m) => ({ role: m.role, content: m.content })), attachments, mode: wantImage ? "image" : "chat" } });
      const first = await Promise.race([direct, new Promise<"slow">((r) => setTimeout(() => r("slow"), CHAT_HANDOFF_MS))]);
      if (first === "slow") {
        // أخد أكتر من 20 ثانية: نكمّل على السيرفر عشان الرد يوصل حتى لو خرج (المرفقات مش بتتنقل، فبنستنى الرد المباشر)
        const cid = attachments.length ? null : await ensureChat(next);
        if (cid) {
          void direct.catch(() => undefined);
          const id = await submitJob(jc, { chatId: cid, kind: "chat", prompt: t, context: next.map(strip) });
          tracked.current.add(id); watch(cid);
          return;
        }
      }
      // لو الطلب اتعلّق في الشبكة (بيحصل على شبكات بتقطع الطلبات الطويلة) لازم نرجع
      // برسالة واضحة بدل ما الشاشة تفضل «بيفكر» للأبد — ده اللي كان بيبان كأن المساعد مش بيرد.
      const { data, error } = await Promise.race([
        direct,
        new Promise<{ data: null; error: Error }>((r) => setTimeout(() => r({ data: null, error: new Error("ai-timeout") }), 45000)),
      ]);
      if (error) throw error;
      const d = data as { reply?: string; image?: { mime: string; data: string } };
      if (!d?.reply) throw new Error("empty");
      // المساعد قال «جاري التنفيذ» من غير توليد فعلي: بنشغّل التوليد بنفسنا لو الطلب ميديا، أو بنوضّح السبب
      if (!d.image && claimsGeneration(d.reply)) {
        const kind2 = guessMediaFromText(t) ?? detectMedia(t);
        const cid2 = kind2 ? await ensureChat(next) : null;
        if (kind2 && cid2) {
          if (kind2 === "video") setWaitMsg("بيتولّد الفيديو… ممكن ياخد من دقيقة لدقيقتين");
          const id2 = await submitJob(jc, { chatId: cid2, kind: kind2, prompt: t, context: next.map(strip) });
          tracked.current.add(id2); watch(cid2);
          return;
        }
        throw new Error("no-media-claim");
      }
      // الصورة بتتكتب في ملف مؤقت وتتعرض منه: الـdata URI الكبير بيطلع فاضي على أندرويد
      let imgUri: string | undefined;
      if (d.image) {
        try {
          const ext = d.image.mime.includes("png") ? "png" : d.image.mime.includes("webp") ? "webp" : "jpg";
          imgUri = `${legacyFs.cacheDirectory}ai-gen-${Date.now()}.${ext}`;
          await legacyFs.writeAsStringAsync(imgUri, d.image.data, { encoding: "base64" });
        } catch { imgUri = `data:${d.image.mime};base64,${d.image.data}`; }
      }
      setMsgsTracked([...next, { role: "assistant", content: d.reply, img: imgUri }]);
      if (voiceMode) void speakReply(d.reply);
    } catch (e) {
      // احتياطي الصور: لو مسار الشات فشل نطلب ai-image مباشرة (سلسلة مزودات على السيرفر)
      if (wantImage) {
        try {
          const { data: gi } = await supabase.functions.invoke("ai-image", { body: { prompt: promptT, size: "1024x1024" } });
          const g = gi as { ok?: boolean; mime?: string; image_base64?: string } | null;
          if (g?.ok && g.image_base64) {
            const ext = String(g.mime ?? "").includes("png") ? "png" : "jpg";
            const uri = `${legacyFs.cacheDirectory}ai-gen-${Date.now()}.${ext}`;
            await legacyFs.writeAsStringAsync(uri, g.image_base64, { encoding: "base64" });
            setMsgsTracked([...next, { role: "assistant", content: "اتفضل الصورة", img: uri }]);
            setBusy(false); setWaitMsg(null);
            return;
          }
        } catch { /* نكمّل لرسالة الخطأ */ }
      }
      // رسالة الخطأ بتظهر للمستخدم بس، ومش بتتحفظ في التاريخ (ما بتتبعتش للسيرفر)
      logAi("reply-failed", e);
      setNotice(await errText(e));
    } finally { setWaitMsg(null); setBusy(false); setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50); }
  }

  return (
    <ScreenShell keyboardManaged>
      <View style={s.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Ionicons name="arrow-forward" size={24} color={colors.text} /></Pressable>
        <Text style={[s.title, { flex: 1 }]}>مساعدك في WANAS</Text>
        <Pressable onPress={() => openPanel(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="المحادثات"><Ionicons name="ellipsis-vertical" size={24} color={colors.goldText} /></Pressable>
        <Pressable onPress={newChat} hitSlop={10} accessibilityRole="button" accessibilityLabel="محادثة جديدة"><Ionicons name="create-outline" size={24} color={colors.goldText} /></Pressable>
      </View>
      <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center", paddingHorizontal: 16, paddingBottom: 4 }}>حافظ على أسرارك ولا ترسلها لي هنا حفاظًا عليك</Text>
      <KeyboardAvoid style={{ flex: 1 }} behavior="padding">
        <FlatList ref={list} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.goldText} />} data={msgs.filter((m) => !isPlaceholder(m))} keyExtractor={(_, i) => String(i)} contentContainerStyle={{ padding: 16, gap: 10 }}
          ListEmptyComponent={<Text style={s.empty}>اسألني أي حاجة — أفكار منشورات، صياغة رسالة، أو أي سؤال.</Text>}
          renderItem={({ item }) => (
            <Pressable onLongPress={() => setSel(item)} delayLongPress={320} accessibilityLabel="خيارات الرسالة" style={[s.bub, item.role === "user" ? s.me : s.bot, (!!item.img || !!item.video) && s.mediaBub]}>
              {!!item.voice && <VoiceNote path={item.voice.path} label="رسالة صوتية" />}
              {!!item.files?.length && item.files.map((f, i) => (
                <View key={i} style={s.fileRow}><Ionicons name={kindIcon(f.kind)} size={16} color="#000" /><Text numberOfLines={1} style={[s.tx, { fontSize: 12, flexShrink: 1 }]}>{f.name}</Text></View>
              ))}
              {!!item.video && publicMediaUrl(item.video) && <View style={{ width: 250 }}><ChatVideo url={publicMediaUrl(item.video) as string} /><Pressable onPress={() => void saveMedia(publicMediaUrl(item.video) as string, "mp4")} style={s.dl} accessibilityLabel="حفظ"><Ionicons name="download-outline" size={18} color="#fff" /></Pressable></View>}
              {!!item.img && publicMediaUrl(item.img) && <Pressable onPress={() => setViewImg(publicMediaUrl(item.img) as string)} accessibilityLabel="صورة"><Image source={{ uri: publicMediaUrl(item.img) as string }} style={s.genImg} resizeMode="cover" onError={(e) => { void reportCrash({ phase: "launch", message: "ai-img " + String(e.nativeEvent?.error ?? "").slice(0, 120) }); }} /></Pressable>}
              {!item.img && !item.video && !item.voice && <Text style={[s.tx, { color: "#000000" }]}>{stripMd(item.content)}</Text>}
              {item.role === "assistant" && !item.img && !item.video && !!item.content.trim() && (
                <Pressable onPress={() => void toggleSpeak(item)} hitSlop={8} accessibilityRole="button" accessibilityLabel={speaking === item ? "وقّف القراءة" : "اقرأ الرد"} style={{ alignSelf: "flex-start", marginTop: 6 }}>
                  <Ionicons name={speaking === item ? "stop-circle-outline" : "volume-high-outline"} size={20} color="#000" />
                </Pressable>
              )}
            </Pressable>
          )} />
        {notice && <Text style={[s.empty, { marginTop: 0, paddingHorizontal: 16 }]}>{notice}</Text>}
        {!!vmDbg && voiceMode && <Text style={{ color: colors.muted, fontSize: 10, textAlign: "center", paddingHorizontal: 16 }} numberOfLines={2}>{vmDbg}</Text>}
        {editIdx != null && (
          <View style={s.editBar}>
            <Ionicons name="create-outline" size={18} color={colors.goldText} />
            <Text style={s.editTx}>تعديل الرسالة</Text>
            <Pressable onPress={() => { setEditIdx(null); setText(""); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="إلغاء التعديل"><Ionicons name="close-circle" size={22} color={colors.muted} /></Pressable>
          </View>
        )}
        {busy && <ActivityIndicator color={colors.goldText} style={{ margin: 8 }} />}
        {atts.length > 0 && (
          <View style={s.chips}>
            {atts.map((a, i) => (a.kind === "audio" ? (
              <View key={i} style={[s.chip, { paddingVertical: 4 }]}>
                <VoiceNote path={a.uri} label="تسجيلك" />
                <Pressable onPress={() => setAtts((x) => x.filter((_, j) => j !== i))} hitSlop={8} accessibilityLabel="شيل التسجيل"><Ionicons name="close" size={16} color={colors.muted} /></Pressable>
              </View>
            ) : (
              <View key={i} style={s.chip}>
                <Ionicons name={kindIcon(a.kind)} size={16} color={colors.goldText} />
                <Text numberOfLines={1} style={s.chipTx}>{a.name}</Text>
                <Pressable onPress={() => setAtts((x) => x.filter((_, j) => j !== i))} hitSlop={8} accessibilityLabel="شيل المرفق"><Ionicons name="close" size={16} color={colors.muted} /></Pressable>
              </View>
            )))}
          </View>
        )}
        {tray && (
          <View style={s.tray}>
            <Pressable style={s.trayBtn} onPress={() => void pickImage().then((m) => addAtt(m, "image"))} accessibilityLabel="صورة"><Ionicons name="image-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>صورة</Text></Pressable>
            <Pressable style={s.trayBtn} onPress={() => void pickVideo().then((m) => addAtt(m, "video"))} accessibilityLabel="فيديو"><Ionicons name="videocam-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>فيديو</Text></Pressable>
            <Pressable style={s.trayBtn} onPress={() => void pickFile().then((m) => addAtt(m, m?.mime.startsWith("audio/") ? "audio" : "file"))} accessibilityLabel="ملف"><Ionicons name="document-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>ملف</Text></Pressable>
            <Pressable style={[s.trayBtn, vidMode && s.trayOn]} onPress={() => { setVidMode((v) => !v); setImgMode(false); setTray(false); }} accessibilityLabel="ولّد فيديو"><Ionicons name="film-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>ولّد فيديو</Text></Pressable>
            <Pressable style={[s.trayBtn, voiceMode && s.trayOn]} onPress={() => { setVoiceMode((v) => !v); setTray(false); }} accessibilityLabel="وضع الكلام"><Ionicons name="mic-circle-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>وضع الكلام</Text></Pressable>
            <Pressable style={[s.trayBtn, imgMode && s.trayOn]} onPress={() => { setImgMode((v) => !v); setVidMode(false); setTray(false); }} accessibilityLabel="ارسم صورة"><Ionicons name="color-palette-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>ارسم</Text></Pressable>
          </View>
        )}
        {rec && <Text style={[s.empty, { marginTop: 0, color: colors.red }]}>بيسجّل… اضغط الميكروفون تاني عشان توقّف</Text>}
        {voiceMode && !rec && vm === "idle" && <Text style={[s.empty, { marginTop: 0 }]}>وضع الكلام مفعّل: دوس الميكروفون واتكلم، وأنا هرد عليك بالصوت</Text>}
        {vm === "stt" && <Text style={[s.empty, { marginTop: 0 }]}>بيفرّغ التسجيل…</Text>}
        {vm === "think" && <Text style={[s.empty, { marginTop: 0 }]}>بيفكر…</Text>}
        {vm === "speak" && <Text style={[s.empty, { marginTop: 0 }]}>بيتكلم… دوس على السماعة عشان توقّف</Text>}
        {vidMode && <Text style={[s.empty, { marginTop: 0 }]}>وضع الفيديو: اكتب وصف المقطع اللي عايزه</Text>}
        {waitMsg && <Text style={[s.empty, { marginTop: 0 }]}>{waitMsg}</Text>}
        {imgMode && <Text style={[s.empty, { marginTop: 0 }]}>وضع الرسم: اكتب وصف الصورة اللي عايزها</Text>}
        <View style={s.bar}>
          <Pressable onPress={() => router.push("/voice-call" as never)} accessibilityRole="button" accessibilityLabel="مكالمة صوتية مع المساعد" style={s.attach}>
            <Ionicons name="call-outline" size={20} color={colors.goldText} />
          </Pressable>
          <Pressable onPress={() => setTray((v) => !v)} accessibilityRole="button" accessibilityLabel="إرفاق" style={s.attach}>
            <Ionicons name={tray ? "close" : "attach"} size={22} color={colors.goldText} />
          </Pressable>
          <Pressable onPress={() => void toggleRec()} accessibilityRole="button" accessibilityLabel="فويس" style={[s.attach, rec && { backgroundColor: colors.red }]}>
            <Ionicons name={rec ? "stop" : "mic-outline"} size={20} color={rec ? "#fff" : colors.goldText} />
          </Pressable>
          <TextInput value={text} onChangeText={setText} placeholder="اكتب رسالتك…" placeholderTextColor={colors.muted} style={s.input} multiline />
          <Pressable onPress={() => void send()} accessibilityRole="button" accessibilityLabel="إرسال" disabled={busy || rec || (!text.trim() && !atts.length)} style={[s.send, (busy || !text.trim()) && { opacity: 0.5 }]}>
            <Ionicons name="send" size={20} color={colors.ink} />
          </Pressable>
        </View>
      </KeyboardAvoid>
      {panel && (
        <View style={s.panelWrap} pointerEvents="box-none">
          <Pressable style={s.panelBack} onPress={() => openPanel(false)} accessibilityLabel="قفل" />
          <Animated.View style={[s.panel, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 8 }, { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [I18nManager.isRTL ? -320 : 320, 0] }) }] }]}>
            <View style={s.panelHead}>
              <Text style={s.title}>محادثاتك</Text>
              <Pressable onPress={() => openPanel(false)} hitSlop={10} accessibilityLabel="قفل"><Ionicons name="close" size={22} color={colors.text} /></Pressable>
            </View>
            <Pressable onPress={newChat} style={s.newBtn} accessibilityRole="button"><Ionicons name="add" size={20} color={colors.ink} /><Text style={s.newTx}>محادثة جديدة</Text></Pressable>
            <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 8 }}>
              <Text style={{ color: colors.text, fontSize: 13 }}>صوت القراءة</Text>
              {(["f", "m"] as TtsVoice[]).map((v) => (
                <Pressable key={v} onPress={() => { setTtsVoiceSt(v); void setTtsVoice(v); }} accessibilityRole="button" accessibilityState={{ selected: ttsVoice === v }} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: ttsVoice === v ? colors.goldText : colors.muted, backgroundColor: ttsVoice === v ? colors.goldText : "transparent" }}>
                  <Text style={{ color: ttsVoice === v ? colors.ink : colors.text, fontSize: 13 }}>{v === "m" ? "صوت رجالي" : "صوت نسائي"}</Text>
                </Pressable>
              ))}
            </View>
            <FlatList data={chats} keyExtractor={(c) => c.id} contentContainerStyle={{ gap: 6, paddingBottom: 24 }}
              ListEmptyComponent={<Text style={s.empty}>مفيش محادثات قديمة لسه</Text>}
              renderItem={({ item }) => (
                <View style={[s.chatRow, item.id === chatId && s.chatRowOn]}>
                  <Pressable style={{ flex: 1 }} onPress={() => void openChat(item.id)} accessibilityRole="button">
                    <Text numberOfLines={1} style={s.chatTitle}>{item.title || "محادثة"}</Text>
                    <Text style={s.chatDate}>{new Date(item.updated_at).toLocaleDateString("ar-EG-u-nu-latn")}</Text>
                  </Pressable>
                  <Pressable onPress={() => void togglePin(item)} hitSlop={8} accessibilityRole="button" accessibilityLabel={item.pinned ? "إلغاء التثبيت" : "تثبيت المحادثة"} style={{ marginHorizontal: 8 }}><Ionicons name={item.pinned ? "pin" : "pin-outline"} size={20} color={item.pinned ? colors.goldText : colors.muted} /></Pressable>
                  <Pressable onPress={() => void deleteChat(item.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={delId === item.id ? "تأكيد المسح" : "امسح المحادثة"} style={delId === item.id ? s.delOn : undefined}>
                    {delId === item.id ? <Text style={s.delTx}>تأكيد المسح</Text> : <Ionicons name="trash-outline" size={20} color={colors.muted} />}
                  </Pressable>
                </View>
              )} />
          </Animated.View>
        </View>
      )}
      <ActionSheet visible={!!sel} onClose={() => setSel(null)} title="خيارات الرسالة" subtitle={sel ? stripMd(sel.content).slice(0, 80) : null} pill={sel ? (sel.role === "user" ? "رسالتك" : "المساعد") : null} sections={sel ? selSections(sel) : []} />
      <Modal visible={!!viewImg} transparent animationType="fade" onRequestClose={() => setViewImg(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.95)", paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <View style={{ flexDirection: "row-reverse", justifyContent: "space-between", padding: 14 }}>
            <Pressable onPress={() => setViewImg(null)} hitSlop={12} accessibilityLabel="إغلاق"><Ionicons name="close" size={28} color="#fff" /></Pressable>
            <Pressable onPress={() => viewImg && void saveMedia(viewImg, "jpg")} hitSlop={12} accessibilityLabel="حفظ"><Ionicons name="download-outline" size={26} color="#fff" /></Pressable>
          </View>
          {!!viewImg && <Image source={{ uri: viewImg }} style={{ flex: 1 }} resizeMode="contain" />}
        </View>
      </Modal>
    </ScreenShell>
  );
}

const s = themedStyles(() => StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_900Black" },
  empty: { color: colors.muted, textAlign: "center", marginTop: 40, lineHeight: 24 },
  mediaBub: { backgroundColor: "transparent", borderWidth: 0, padding: 0 },
  dl: { position: "absolute", top: 8, left: 8, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  bub: { maxWidth: "85%", borderRadius: 20, padding: 12 },
  me: { alignSelf: "flex-end", backgroundColor: "#FFD54A", borderBottomRightRadius: 6 },
  bot: { alignSelf: "flex-start", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#000000", borderBottomLeftRadius: 6 },
  tx: { color: colors.text, fontSize: 15, lineHeight: 24, textAlign: "right" },
  bar: { flexDirection: "row", gap: 8, padding: 12, alignItems: "flex-end" },
  input: { flex: 1, minHeight: 46, maxHeight: 120, backgroundColor: colors.surface2, borderRadius: 24, paddingHorizontal: 16, color: colors.text, textAlign: "right", borderWidth: 1, borderColor: colors.border },
  attach: { width: 40, height: 46, borderRadius: 20, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6, paddingHorizontal: 12 },
  chip: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: colors.surface2, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6, maxWidth: 220 },
  chipTx: { color: colors.text, fontSize: 12, flexShrink: 1 },
  tray: { flexDirection: "row-reverse", justifyContent: "space-around", marginHorizontal: 12, padding: 8, borderRadius: 18, backgroundColor: colors.surface2 },
  trayBtn: { alignItems: "center", gap: 2, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  trayOn: { backgroundColor: "rgba(255,213,74,0.25)" },
  trayTx: { color: colors.text, fontSize: 11 },
  editBar: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginHorizontal: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: colors.surface2 },
  editTx: { flex: 1, color: colors.text, fontSize: 13, textAlign: "right" },
  fileRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6, marginBottom: 4 },
  genImg: { width: 240, height: 240, borderRadius: 14, marginBottom: 6, alignSelf: "center" },
  panelWrap: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, flexDirection: "row-reverse" },
  panelBack: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { width: "78%", maxWidth: 340, backgroundColor: colors.surface, padding: 16, gap: 10, borderTopLeftRadius: 24, borderBottomLeftRadius: 24 },
  panelHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  newBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: colors.gold, borderRadius: 18, paddingVertical: 10 },
  newTx: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 14 },
  chatRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface2, borderRadius: 16, padding: 12 },
  chatRowOn: { borderWidth: 1, borderColor: colors.gold },
  chatTitle: { color: colors.text, fontSize: 14, textAlign: "right" },
  chatDate: { color: colors.muted, fontSize: 11, textAlign: "right" },
  delOn: { backgroundColor: colors.red, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4 },
  delTx: { color: "#fff", fontSize: 12 },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
}));
