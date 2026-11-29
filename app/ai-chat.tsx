import React, { useRef, useState } from "react";
import { IText } from "@/components/app-icon";
import { View, Text, StyleSheet, TextInput, FlatList, ActivityIndicator, KeyboardAvoidingView, Image, Animated, I18nManager, Modal } from "react-native";
import * as MediaLibrary from "expo-media-library/legacy";
import { showSnack } from "@/lib/dialog";
import * as legacyFs from "expo-file-system/legacy";
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync } from "expo-audio";
import { reportCrash } from "@/lib/crash-report";
import { WanasVideo } from "@/components/wanas-video";
import { pickImage, pickVideo, pickFile, type PickedMedia } from "@/lib/media";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable } from "@/components/sound-pressable";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Msg = { role: "user" | "assistant"; content: string; files?: { name: string; kind: string }[]; img?: string; video?: string };
type Att = { uri: string; name: string; mime: string; kind: "image" | "video" | "audio" | "file"; size?: number };
const MAX_BYTES = 15 * 1024 * 1024;
const kindIcon = (k: string) => (k === "image" ? "image-outline" : k === "video" ? "videocam-outline" : k === "audio" ? "mic-outline" : "document-outline") as React.ComponentProps<typeof Ionicons>["name"];
const IMG_INTENT = /(ارسم|ارسملي|ولّد|ولد|صمم|اعمل|اعملي|سوي|generate|draw|create|make)[^\n]{0,24}(صورة|صوره|صور|رسمة|لوجو|شعار|image|picture|logo|poster|photo)/i;

const VID_INTENT = /(اعمل|اعملي|اعملّي|سوي|سوّي|ولّد|ولد|صمم|عايز|عاوز|عايزة|هات|جيب|محتاج|أريد|اريد|ابغى|generate|create|make|i want|give me)[^\n]{0,30}(فيديو|فديو|مقطع|clip|video)/i;

const pendingGen = new Map<string, "image" | "video">();
const genDone = new Set<(cid: string, res: Msg | null, err: string | null) => void>();
const persistable = (m: Msg): Msg => ({ role: m.role, content: m.content, files: m.files, img: m.img && /^https?:/i.test(m.img) ? m.img : undefined, video: m.video });
const isPlaceholder = (m: Msg) => m.role === "assistant" && !m.img && !m.video && m.content.trim().length < 40 && /\((صورة|فيديو|video)\)\s*$/.test(m.content.trim());
async function errText(e: unknown): Promise<string> {
  let m = "المساعد مش متاح دلوقتي. جرّب بعد شوية.";
  try {
    const ctx = (e as { context?: Response })?.context;
    const j = ctx && typeof ctx.json === "function" ? await ctx.json() : null;
    if (j?.error && typeof j.error === "string") m = j.error;
  } catch { /* نفضل على الرسالة العامة */ }
  return m;
}
async function appendToChat(cid: string, msg: Msg) {
  const { data } = await supabase.from("ai_chats").select("messages").eq("id", cid).maybeSingle();
  const cur = ((data?.messages as Msg[] | undefined) ?? []);
  await supabase.from("ai_chats").update({ messages: [...cur, persistable(msg)].slice(-40), updated_at: new Date().toISOString() }).eq("id", cid);
}
/** بيولّد صورة أو فيديو ويرجّع رسالة المساعد برابط دايم (مش ملف مؤقت). */
async function generateMedia(kind: "image" | "video", t: string, next: Msg[]): Promise<Msg> {
  if (kind === "video") {
    let id: string | undefined; let lastErr: unknown = null;
    // المزوّد المجاني أحيانًا طابوره ممتلي (503): نعيد المحاولة كل 12 ثانية لحد دقيقتين
    for (let k = 0; k < 10 && !id; k++) {
      const st = await supabase.functions.invoke("ai-video", { body: { action: "start", prompt: t, seconds: 5 } });
      id = (st.data as { id?: string } | null)?.id; lastErr = st.error;
      if (!id) { const st2 = (st.error as { context?: Response } | null)?.context?.status; if (st2 && st2 !== 502) break; await new Promise((r) => setTimeout(r, 12000)); }
    }
    if (!id) throw lastErr ?? new Error("no id");
    const t0 = Date.now();
    while (Date.now() - t0 < 420000) {
      await new Promise((r) => setTimeout(r, 4000));
      const pr = await supabase.functions.invoke("ai-video", { body: { action: "poll", id } });
      const pd = pr.data as { status?: string; url?: string } | null;
      if (pd?.status === "completed" && pd.url) return { role: "assistant", content: "(video)", video: pd.url };
      if (pd?.status === "failed") throw new Error("failed");
    }
    throw Object.assign(new Error("slow"), { context: { json: async () => ({ error: "الفيديو أخد وقت طويل. جرّب تاني بعد شوية." }) } });
  }
  const { data, error } = await supabase.functions.invoke("ai-chat", { body: { messages: next.map((m) => ({ role: m.role, content: m.content })), attachments: [], mode: "image" } });
  if (error) throw error;
  const d = data as { reply?: string; image?: { mime: string; data: string } };
  if (!d?.reply || !d.image) throw new Error("empty");
  const ext = d.image.mime.includes("png") ? "png" : d.image.mime.includes("webp") ? "webp" : "jpg";
  const local = `${legacyFs.cacheDirectory}ai-gen-${Date.now()}.${ext}`;
  await legacyFs.writeAsStringAsync(local, d.image.data, { encoding: "base64" });
  // نرفع الصورة في التخزين عشان تفضل في المحادثة بعد الخروج والرجوع
  try {
    const { data: au } = await supabase.auth.getUser();
    if (au.user) {
      const blob = await (await fetch(local)).blob();
      const path = `${au.user.id}/ai/${Date.now()}.${ext}`;
      const up = await supabase.storage.from("chat-media").upload(path, blob, { contentType: d.image.mime, upsert: false });
      if (!up.error) return { role: "assistant", content: d.reply, img: supabase.storage.from("chat-media").getPublicUrl(path).data.publicUrl };
    }
  } catch { /* نعرض الملف المحلي */ }
  return { role: "assistant", content: d.reply, img: local };
}

/** مساعد ونس الذكي — بيمر على Edge Function «ai-chat» عشان المفتاح يفضل على السيرفر. */
export default function AiChat() {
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
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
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
        await recorder.prepareToRecordAsync(); recorder.record(); setRec(true); setNotice(null);
      } else {
        await recorder.stop(); setRec(false);
        if (recorder.uri) addAtt({ uri: recorder.uri, name: "voice.m4a", mime: "audio/mp4", kind: "audio" } as PickedMedia, "audio");
      }
    } catch { setRec(false); setNotice("التسجيل مش شغّال دلوقتي."); }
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
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) { showSnack("حصلت مشكلة، جرّب تاني"); return; }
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
  const [delId, setDelId] = useState<string | null>(null);
  const loaded = useRef(false);
  const dirty = useRef(false);
  const slide = useRef(new Animated.Value(0)).current;
  const strip = (m: Msg): Msg => ({ role: m.role, content: m.img ? `${m.content} (صورة)` : m.video ? `${m.content} (فيديو)` : m.content, files: m.files });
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
  React.useEffect(() => {
    const l = (cid: string, res: Msg | null, err: string | null) => {
      if (cid !== chatIdRef.current) return;
      if (res) setMsgs((m) => (m.some((x) => (x.img && x.img === res.img) || (x.video && x.video === res.video)) ? m : [...m, res]));
      if (err) setNotice(err);
      setBusy(false); setWaitMsg(null);
      setTimeout(() => list.current?.scrollToEnd({ animated: true }), 80);
    };
    genDone.add(l);
    // رجعت للشاشة وفي توليد شغّال: نفتح المحادثة دي ونرجّع حالة التحميل
    const first = pendingGen.keys().next().value as string | undefined;
    if (first) void openChat(first);
    return () => { genDone.delete(l); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setMsgsTracked = (v: Msg[]) => { dirty.current = true; setMsgs(v); };
  function openPanel(open: boolean) {
    if (open) { setPanel(true); void refreshChats(); }
    Animated.timing(slide, { toValue: open ? 1 : 0, duration: 220, useNativeDriver: true }).start(() => { if (!open) setPanel(false); });
  }
  async function openChat(id: string) {
    const { data } = await supabase.from("ai_chats").select("messages").eq("id", id).maybeSingle();
    dirty.current = false; setChatId(id); chatIdRef.current = id; setMsgs(((data?.messages as Msg[] | undefined) ?? [])); setNotice(null); openPanel(false);
    const pk = pendingGen.get(id); setBusy(!!pk); setWaitMsg(pk === "video" ? "بيتولّد الفيديو… ممكن ياخد من دقيقة لدقيقتين" : null);
  }
  function newChat() { dirty.current = false; setChatId(null); chatIdRef.current = null; setMsgs([]); setNotice(null); setBusy(false); setWaitMsg(null); openPanel(false); }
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

  async function send() {
    const raw = text.trim();
    if ((!raw && !atts.length) || busy || rec) return;
    const t = raw || "حلّل المرفق ده وقولي إيه فيه.";
    const wantImage = !atts.length && (imgMode || IMG_INTENT.test(t));
    const wantVideo = (vidMode || VID_INTENT.test(t)) && !atts.length;
    const sent = atts;
    const next: Msg[] = [...msgs, { role: "user", content: t, files: sent.map((a) => ({ name: a.name, kind: a.kind })) }];
    setMsgsTracked(next); setText(""); setAtts([]); setImgMode(false); setVidMode(false); setTray(false); setBusy(true); setNotice(null);
    if (wantVideo || wantImage) {
      // التوليد بيكمّل في الخلفية ونتيجته بتتحفظ في المحادثة حتى لو خرج من الشاشة
      const kind = wantVideo ? "video" : "image";
      const cid = await ensureChat(next);
      if (!cid) { setBusy(false); setNotice("المساعد مش متاح دلوقتي. جرّب بعد شوية."); return; }
      pendingGen.set(cid, kind);
      if (kind === "video") setWaitMsg("بيتولّد الفيديو… ممكن ياخد من دقيقة لدقيقتين");
      void (async () => {
        let res: Msg | null = null; let err: string | null = null;
        try { res = await generateMedia(kind, t, next); } catch (e) { err = await errText(e); }
        try { if (res) await appendToChat(cid, res); } catch { /* الشاشة لسه هتعرض النتيجة */ }
        pendingGen.delete(cid);
        genDone.forEach((l) => l(cid, res, err));
      })();
      return;
    }
    try {
      const attachments = [];
      for (const a of sent) attachments.push({ name: a.name, mime: a.mime, data: await legacyFs.readAsStringAsync(a.uri, { encoding: "base64" }) });
      const { data, error } = await supabase.functions.invoke("ai-chat", { body: { messages: next.map((m) => ({ role: m.role, content: m.content })), attachments, mode: wantImage ? "image" : "chat" } });
      if (error) throw error;
      const d = data as { reply?: string; image?: { mime: string; data: string } };
      if (!d?.reply) throw new Error("empty");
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
    } catch (e) {
      // رسالة الخطأ بتظهر للمستخدم بس، ومش بتتحفظ في التاريخ (ما بتتبعتش للسيرفر)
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
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <FlatList ref={list} data={msgs.filter((m) => !isPlaceholder(m))} keyExtractor={(_, i) => String(i)} contentContainerStyle={{ padding: 16, gap: 10 }}
          ListEmptyComponent={<Text style={s.empty}>اسألني أي حاجة — أفكار منشورات، صياغة رسالة، أو أي سؤال.</Text>}
          renderItem={({ item }) => (
            <View style={[s.bub, item.role === "user" ? s.me : s.bot, (!!item.img || !!item.video) && s.mediaBub]}>
              {!!item.files?.length && item.files.map((f, i) => (
                <View key={i} style={s.fileRow}><Ionicons name={kindIcon(f.kind)} size={16} color="#000" /><Text numberOfLines={1} style={[s.tx, { fontSize: 12, flexShrink: 1 }]}>{f.name}</Text></View>
              ))}
              {!!item.video && <View style={{ width: 250 }}><WanasVideo url={item.video} /><Pressable onPress={() => void saveMedia(item.video as string, "mp4")} style={s.dl} accessibilityLabel="حفظ"><Ionicons name="download-outline" size={18} color="#fff" /></Pressable></View>}
              {!!item.img && <Pressable onPress={() => setViewImg(item.img as string)} accessibilityLabel="صورة"><Image source={{ uri: item.img }} style={s.genImg} resizeMode="cover" onError={(e) => { void reportCrash({ phase: "launch", message: "ai-img " + String(e.nativeEvent?.error ?? "").slice(0, 120) }); }} /></Pressable>}
              {!item.img && !item.video && <Text selectable style={[s.tx, { color: "#000000" }]}>{item.content}</Text>}
            </View>
          )} />
        {notice && <Text style={[s.empty, { marginTop: 0, paddingHorizontal: 16 }]}>{notice}</Text>}
        {busy && <ActivityIndicator color={colors.goldText} style={{ margin: 8 }} />}
        {atts.length > 0 && (
          <View style={s.chips}>
            {atts.map((a, i) => (
              <View key={i} style={s.chip}>
                <Ionicons name={kindIcon(a.kind)} size={16} color={colors.goldText} />
                <Text numberOfLines={1} style={s.chipTx}>{a.name}</Text>
                <Pressable onPress={() => setAtts((x) => x.filter((_, j) => j !== i))} hitSlop={8} accessibilityLabel="شيل المرفق"><Ionicons name="close" size={16} color={colors.muted} /></Pressable>
              </View>
            ))}
          </View>
        )}
        {tray && (
          <View style={s.tray}>
            <Pressable style={s.trayBtn} onPress={() => void pickImage().then((m) => addAtt(m, "image"))} accessibilityLabel="صورة"><Ionicons name="image-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>صورة</Text></Pressable>
            <Pressable style={s.trayBtn} onPress={() => void pickVideo().then((m) => addAtt(m, "video"))} accessibilityLabel="فيديو"><Ionicons name="videocam-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>فيديو</Text></Pressable>
            <Pressable style={s.trayBtn} onPress={() => void pickFile().then((m) => addAtt(m, m?.mime.startsWith("audio/") ? "audio" : "file"))} accessibilityLabel="ملف"><Ionicons name="document-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>ملف</Text></Pressable>
            <Pressable style={[s.trayBtn, vidMode && s.trayOn]} onPress={() => { setVidMode((v) => !v); setImgMode(false); setTray(false); }} accessibilityLabel="ولّد فيديو"><Ionicons name="film-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>ولّد فيديو</Text></Pressable>
            <Pressable style={[s.trayBtn, imgMode && s.trayOn]} onPress={() => { setImgMode((v) => !v); setVidMode(false); setTray(false); }} accessibilityLabel="ارسم صورة"><Ionicons name="color-palette-outline" size={22} color={colors.goldText} /><Text style={s.trayTx}>ارسم</Text></Pressable>
          </View>
        )}
        {rec && <Text style={[s.empty, { marginTop: 0, color: colors.red }]}>بيسجّل… اضغط الميكروفون تاني عشان توقّف</Text>}
        {vidMode && <Text style={[s.empty, { marginTop: 0 }]}>وضع الفيديو: اكتب وصف المقطع اللي عايزه</Text>}
        {waitMsg && <Text style={[s.empty, { marginTop: 0 }]}>{waitMsg}</Text>}
        {imgMode && <Text style={[s.empty, { marginTop: 0 }]}>وضع الرسم: اكتب وصف الصورة اللي عايزها</Text>}
        <View style={s.bar}>
          <Pressable onPress={() => setTray((v) => !v)} accessibilityRole="button" accessibilityLabel="إرفاق" style={s.attach}>
            <Ionicons name={tray ? "close" : "attach"} size={22} color={colors.goldText} />
          </Pressable>
          <Pressable onPress={() => void toggleRec()} accessibilityRole="button" accessibilityLabel="فويس" style={[s.attach, rec && { backgroundColor: colors.red }]}>
            <Ionicons name={rec ? "stop" : "mic-outline"} size={20} color={rec ? "#fff" : colors.goldText} />
          </Pressable>
          <TextInput value={text} onChangeText={setText} placeholder="اكتب رسالتك…" placeholderTextColor={colors.muted} style={s.input} multiline />
          <Pressable onPress={send} accessibilityRole="button" accessibilityLabel="إرسال" disabled={busy || rec || (!text.trim() && !atts.length)} style={[s.send, (busy || !text.trim()) && { opacity: 0.5 }]}>
            <Ionicons name="send" size={20} color={colors.ink} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
      {panel && (
        <View style={s.panelWrap} pointerEvents="box-none">
          <Pressable style={s.panelBack} onPress={() => openPanel(false)} accessibilityLabel="قفل" />
          <Animated.View style={[s.panel, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 8 }, { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [I18nManager.isRTL ? -320 : 320, 0] }) }] }]}>
            <View style={s.panelHead}>
              <Text style={s.title}>محادثاتك</Text>
              <Pressable onPress={() => openPanel(false)} hitSlop={10} accessibilityLabel="قفل"><Ionicons name="close" size={22} color={colors.text} /></Pressable>
            </View>
            <Pressable onPress={newChat} style={s.newBtn} accessibilityRole="button"><Ionicons name="add" size={20} color={colors.ink} /><Text style={s.newTx}>محادثة جديدة</Text></Pressable>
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
