import React, { useRef, useState } from "react";
import { IText } from "@/components/app-icon";
import { View, Text, StyleSheet, TextInput, FlatList, ActivityIndicator, KeyboardAvoidingView, Image } from "react-native";
import * as legacyFs from "expo-file-system/legacy";
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync } from "expo-audio";
import { WanasVideo } from "@/components/wanas-video";
import { pickImage, pickVideo, pickFile, type PickedMedia } from "@/lib/media";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable } from "@/components/sound-pressable";
import { useRouter } from "expo-router";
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
  React.useEffect(() => {
    void AsyncStorage.getItem("wanas:ai-chat").then((v) => { if (v) try { setMsgs(JSON.parse(v) as Msg[]); } catch { /* تاريخ تالف */ } }).catch(() => undefined);
  }, []);
  React.useEffect(() => { void AsyncStorage.setItem("wanas:ai-chat", JSON.stringify(msgs.slice(-40).map((m) => ({ ...m, img: undefined, ...(m.img ? { content: `${m.content} (صورة)` } : {}), video: undefined, ...(m.video ? { content: `${m.content} (فيديو)` } : {}) })))).catch(() => undefined); }, [msgs]);

  async function send() {
    const raw = text.trim();
    if ((!raw && !atts.length) || busy || rec) return;
    const t = raw || "حلّل المرفق ده وقولي إيه فيه.";
    const wantImage = !atts.length && (imgMode || IMG_INTENT.test(t));
    const wantVideo = vidMode && !atts.length;
    const sent = atts;
    const next: Msg[] = [...msgs, { role: "user", content: t, files: sent.map((a) => ({ name: a.name, kind: a.kind })) }];
    setMsgs(next); setText(""); setAtts([]); setImgMode(false); setVidMode(false); setTray(false); setBusy(true); setNotice(null);
    try {
      if (wantVideo) {
        setWaitMsg("بيتولّد الفيديو… ممكن ياخد من دقيقة لدقيقتين");
        let id: string | undefined; let lastErr: unknown = null;
        // المزوّد المجاني أحيانًا طابوره ممتلي (503): نعيد المحاولة كل 12 ثانية لحد دقيقتين
        for (let k = 0; k < 10 && !id; k++) {
          const st = await supabase.functions.invoke("ai-video", { body: { action: "start", prompt: t, seconds: 5 } });
          id = (st.data as { id?: string } | null)?.id; lastErr = st.error;
          if (!id) { const st2 = (st.error as { context?: Response } | null)?.context?.status; if (st2 && st2 !== 502) break; await new Promise((r) => setTimeout(r, 12000)); }
        }
        if (!id) throw lastErr ?? new Error("no id");
        const t0 = Date.now();
        while (Date.now() - t0 < 240000) {
          await new Promise((r) => setTimeout(r, 4000));
          const pr = await supabase.functions.invoke("ai-video", { body: { action: "poll", id } });
          const pd = pr.data as { status?: string; url?: string } | null;
          if (pd?.status === "completed" && pd.url) { setMsgs([...next, { role: "assistant", content: "اتفضّل الفيديو", video: pd.url }]); setWaitMsg(null); return; }
          if (pd?.status === "failed") throw new Error("failed");
        }
        setWaitMsg(null);
        setNotice("الفيديو أخد وقت طويل. جرّب تاني بعد شوية.");
        return;
      }
      if (wantImage) {
        // التوليد من جهاز المستخدم نفسه: Pollinations المجاني بيحدّد صورة كل 45 ثانية لكل IP، وسيرفرنا مشترك فبيتحدد بسرعة.
        const q = encodeURIComponent(t.slice(0, 400));
        const dest = `${legacyFs.cacheDirectory}ai-gen-${Date.now()}.jpg`;
        try {
          const r = await legacyFs.downloadAsync(`https://image.pollinations.ai/prompt/${q}?width=768&height=768&nologo=true&seed=${Math.floor(Math.random() * 1e6)}`, dest);
          if (r.status === 200 && (r.headers?.["Content-Type"] ?? r.headers?.["content-type"] ?? "").startsWith("image/")) {
            const b64 = await legacyFs.readAsStringAsync(r.uri, { encoding: "base64" });
            setMsgs([...next, { role: "assistant", content: "اتفضّل الصورة", img: `data:image/jpeg;base64,${b64}` }]);
            return;
          }
        } catch { /* نكمّل بالسيرفر */ }
      }
      const attachments = [];
      for (const a of sent) attachments.push({ name: a.name, mime: a.mime, data: await legacyFs.readAsStringAsync(a.uri, { encoding: "base64" }) });
      const { data, error } = await supabase.functions.invoke("ai-chat", { body: { messages: next.map((m) => ({ role: m.role, content: m.content })), attachments, mode: wantImage ? "image" : "chat" } });
      if (error) throw error;
      const d = data as { reply?: string; image?: { mime: string; data: string } };
      if (!d?.reply) throw new Error("empty");
      setMsgs([...next, { role: "assistant", content: d.reply, img: d.image ? `data:${d.image.mime};base64,${d.image.data}` : undefined }]);
    } catch (e) {
      // رسالة الخطأ بتظهر للمستخدم بس، ومش بتتحفظ في التاريخ (ما بتتبعتش للسيرفر)
      let m = "المساعد مش متاح دلوقتي. جرّب بعد شوية.";
      try {
        const ctx = (e as { context?: Response })?.context;
        const j = ctx && typeof ctx.json === "function" ? await ctx.json() : null;
        if (j?.error && typeof j.error === "string") m = j.error;
      } catch { /* نفضل على الرسالة العامة */ }
      setNotice(m);
    } finally { setWaitMsg(null); setBusy(false); setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50); }
  }

  return (
    <ScreenShell keyboardManaged>
      <View style={s.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Ionicons name="arrow-forward" size={24} color={colors.text} /></Pressable>
        <Text style={s.title}>مساعدك في WANAS</Text>
      </View>
      <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center", paddingHorizontal: 16, paddingBottom: 4 }}>حافظ على أسرارك ولا ترسلها لي هنا حفاظًا عليك</Text>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <FlatList ref={list} data={msgs} keyExtractor={(_, i) => String(i)} contentContainerStyle={{ padding: 16, gap: 10 }}
          ListEmptyComponent={<Text style={s.empty}>اسألني أي حاجة — أفكار منشورات، صياغة رسالة، أو أي سؤال.</Text>}
          renderItem={({ item }) => (
            <View style={[s.bub, item.role === "user" ? s.me : s.bot]}>
              {!!item.files?.length && item.files.map((f, i) => (
                <View key={i} style={s.fileRow}><Ionicons name={kindIcon(f.kind)} size={16} color="#000" /><Text numberOfLines={1} style={[s.tx, { fontSize: 12, flexShrink: 1 }]}>{f.name}</Text></View>
              ))}
              {!!item.video && <View style={{ width: 250, marginBottom: 6 }}><WanasVideo url={item.video} /></View>}
              {!!item.img && <Image source={{ uri: item.img }} style={s.genImg} resizeMode="cover" />}
              <Text selectable style={[s.tx, { color: "#000000" }]}>{item.content}</Text>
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
    </ScreenShell>
  );
}

const s = themedStyles(() => StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_900Black" },
  empty: { color: colors.muted, textAlign: "center", marginTop: 40, lineHeight: 24 },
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
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
}));
