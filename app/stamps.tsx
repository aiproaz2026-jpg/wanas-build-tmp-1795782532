import React, { useCallback, useEffect, useState } from "react";
import { DrawnIcon } from "@/components/premium-ui";
import { IText } from "@/components/app-icon";
import { View, Text, StyleSheet, TextInput, ScrollView, Image, ActivityIndicator, Alert } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { pickImage, uploadMedia } from "@/lib/media";
import { WebView } from "react-native-webview";
import { buildCutoutHtml } from "@/lib/cutout-html";
import { nativeCutout } from "@/lib/native-cutout";
import { captureRef } from "react-native-view-shot";
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, createAudioPlayer } from "expo-audio";

import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { friendlyError } from "@/lib/error-text";
type Stamp = {
  id: string;
  owner_id: string;
  name: string;
  image_url: string;
  sound_url: string | null;
  is_public: boolean;
  pack: string;
  emoji: string | null;
  color: string | null;
};

const PACKS = [
  { key: "mine", label: "أختامي" },
  { key: "wanas", label: "أختام ونس" },
  { key: "moods", label: "مشاعر" },
  { key: "occasions", label: "مناسبات" },
];

/**
 * الأختام وصانع الأختام — القسم 19 من دليل الهوية.
 * «اصنع ختمك من أي صورة» — نختار صورة، نرفعها، ونحفظها كختم خاص
 * أو نشاركها في حزمة عامة بعد المراجعة.
 */
export default function StampsScreen() {
  useThemeContext();
  const router = useRouter();
  const [stamps, setStamps] = useState<Stamp[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [pack, setPack] = useState("mine");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<{ uri: string; mime: string; name: string } | null>(null);
  const [makePublic, setMakePublic] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // صانع الأختام: شكل + كتابة فوق الختم + حد أبيض + صوت قصير + حزمة
  type Frame = "full" | "square" | "circle" | "badge";
  const [frame, setFrame] = useState<Frame>("full");
  const [overlay, setOverlay] = useState("");
  const [whiteBorder, setWhiteBorder] = useState(false);
  const [packName, setPackName] = useState("");
  const [cutUri, setCutUri] = useState<string | null>(null);
  const [cutBusy, setCutBusy] = useState(false);
  const [cutMsg, setCutMsg] = useState("");
  const [cutWeb, setCutWeb] = useState(false);
  const cutRef = React.useRef<WebView>(null);
  const cutData = React.useRef<string>("");
  const [soundUri, setSoundUri] = useState<string | null>(null);
  const [recordingSound, setRecordingSound] = useState(false);
  const previewRef = React.useRef<View>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  async function toggleSoundRecord() {
    try {
      if (!recordingSound) {
        const p = await requestRecordingPermissionsAsync();
        if (!p.granted) { setError("اسمح بالميكروفون عشان تسجّل صوت الختم"); return; }
        await recorder.prepareToRecordAsync();
        recorder.record();
        setRecordingSound(true);
        setTimeout(() => { void stopSound(); }, 3000); // أقصى مدة 3 ثواني
      } else await stopSound();
    } catch { setRecordingSound(false); }
  }
  async function stopSound() {
    try { await recorder.stop(); if (recorder.uri) setSoundUri(recorder.uri); } catch { /* */ }
    setRecordingSound(false);
  }
  const frameStyle = (f: Frame) => f === "circle" ? { borderRadius: 999 } : f === "badge" ? { borderRadius: 48 } : f === "square" ? { borderRadius: 14 } : { borderRadius: 0 };

  const load = useCallback(async () => {
    try {
      setError(null);
      const { data: auth } = await supabase.auth.getUser();
      setMe(auth.user?.id ?? null);
      const { data, error: err } = await supabase
        .from("stamps")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(120);
      if (err) throw err;
      setStamps((data ?? []) as Stamp[]);
    } catch (e) {
      setError(friendlyError(e, "تعذّر تحميل الأختام"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await load();
    })();
    return () => {
      active = false;
    };
  }, [load]);

  useEffect(() => {
    if (!cutBusy) return;
    const t = setTimeout(() => { void runNative(); }, 120000);
    return () => clearTimeout(t);
  }, [cutBusy]);

  // آخر خطوة في سلسلة التفريغ: خوارزمية على البيكسلات من غير WebView ولا نت. لو الصفحة ما اشتغلتش بنكمّل بيها بدل ما نبيّن فشل.
  const nativeRan = React.useRef(false);
  async function runNative() {
    if (nativeRan.current) return;
    nativeRan.current = true;
    setCutWeb(false);
    try {
      if (!picked) throw new Error("no image");
      const out = await nativeCutout(picked.uri);
      setCutUri(out); setCutBusy(false);
      setCutMsg("اتفرّغ الختم بالطريقة السريعة (الخلفية الواضحة). لو في تفاصيل ناقصة جرّب صورة بخلفية سادة.");
    } catch {
      setCutBusy(false); setCutMsg("مقدرناش نفرّغ الصورة دي. جرّب صورة تانية أو كمّل بالختم العادي.");
    }
  }
  async function startCutout() {
    if (!picked || cutBusy) return;
    if (cutUri) { setCutUri(null); return; }
    nativeRan.current = false;
    setCutBusy(true); setCutMsg("بنجهّز التفريغ… أول مرة بينزّل نموذج صغير (حوالي 25 ميجا)");
    try {
      const blob = await (await fetch(picked.uri)).blob();
      cutData.current = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error("read")); r.readAsDataURL(blob); });
      setCutWeb(true);
    } catch { setCutBusy(false); setCutMsg("تعذّر قراءة الصورة"); }
  }
  // لو صفحة التفريغ ما قالتش "جاهز" في 15 ثانية (WebView مش شغّال)، نوقف الدوّامة ونقول الحقيقة بدل ما تفضل بتلف
  const cutReady = React.useRef(false);
  useEffect(() => {
    if (!cutWeb) { cutReady.current = false; return; }
    const t = setTimeout(() => {
      if (!cutReady.current) { void runNative(); }
    }, 15000);
    return () => clearTimeout(t);
  }, [cutWeb]);
  function onCutMsg(raw: string) {
    try {
      const m = JSON.parse(raw);
      if (m.t === "ready") { cutReady.current = true; cutRef.current?.postMessage(JSON.stringify({ t: "cut", id: "c1", data: cutData.current })); }
      else if (m.t === "log" && __DEV__) console.log("[cutout]", m.message);
      else if (m.t === "progress") setCutMsg(`بينزّل النموذج… ${Math.round(m.pct || 0)}%`);
      else if (m.t === "done") { setCutUri(m.data); setCutBusy(false); setCutWeb(false); setCutMsg(m.fallback ? "اتفرّغ الختم بالطريقة السريعة (الخلفية الواضحة). لو في تفاصيل ناقصة جرّب صورة بخلفية سادة." : "اتفرّغ الختم"); }
      else if (m.t === "error") { void runNative(); }
    } catch {}
  }

  async function chooseImage() {
    const m = await pickImage();
    if (m) setCutUri(null);
    if (m) setPicked({ uri: m.uri, mime: m.mime, name: m.name });
  }

  async function createStamp() {
    if (!me || !picked) return;
    if (name.trim().length < 1) {
      setError("اكتب اسم للختم");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      let imgUri = picked.uri; let imgMime = picked.mime; let imgName = picked.name;
      const customised = frame !== "full" || !!overlay.trim() || whiteBorder || !!cutUri;
      if (customised && previewRef.current) {
        imgUri = await captureRef(previewRef, { format: "png", quality: 1, result: "tmpfile" });
        imgMime = "image/png"; imgName = `stamp-${Date.now()}.png`;
      }
      const path = await uploadMedia(me, { uri: imgUri, mime: imgMime, name: imgName, kind: "stamp", size: undefined });
      let soundPath: string | null = null;
      if (soundUri) soundPath = await uploadMedia(me, { uri: soundUri, mime: "audio/mp4", name: `stamp-sound-${Date.now()}.m4a`, kind: "audio" });
      const targetPack = packName.trim() || (makePublic ? "wanas" : "mine");
      const { error: err } = await supabase.from("stamps").insert({
        owner_id: me,
        name: name.trim(),
        image_url: path,
        pack: targetPack,
        is_public: makePublic,
        sound_url: soundPath,
      });
      if (err) throw err;
      setName("");
      setPicked(null);
      setMakePublic(false);
      setPack(targetPack === "mine" || targetPack === "wanas" ? targetPack : targetPack);
      setFrame("full"); setOverlay(""); setWhiteBorder(false); setSoundUri(null); setPackName("");
      await load();
    } catch (e) {
      setError(friendlyError(e, "تعذّر إنشاء الختم"));
    } finally {
      setCreating(false);
    }
  }

  async function toggleShare(s: Stamp) {
    const { error: err } = await supabase
      .from("stamps")
      .update({ is_public: !s.is_public, pack: !s.is_public ? "wanas" : "mine" })
      .eq("id", s.id);
    if (err) {
      Alert.alert("تعذّر التعديل", err.message);
      return;
    }
    await load();
  }

  async function remove(s: Stamp) {
    const { error: err } = await supabase.from("stamps").delete().eq("id", s.id);
    if (err) {
      Alert.alert("تعذّر الحذف", err.message);
      return;
    }
    await load();
  }

  const visible = stamps.filter((s) => {
    if (pack === "mine") return s.owner_id === me;
    if (!PACKS.some((p) => p.key === pack)) return s.pack === pack && (s.owner_id === me || s.is_public);
    if (pack === "wanas") return s.is_public;
    return s.pack === pack;
  });

  return (
    <ScreenShell>
      <Header title="الأختام" action="رجوع" onAction={() => router.back()} />

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 60 }}>
        {/* Stamp maker */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>اصنع ختمك</Text>
          <Text style={styles.cardHint}>من أي صورة — حط اسم وسيب الباقي علينا</Text>

          <Pressable style={styles.picker} onPress={chooseImage}>
            {picked ? (
              <Image source={{ uri: picked.uri }} style={styles.pickedImg} />
            ) : (
              <>
                <Ionicons name="add-circle-outline" size={34} color={colors.goldText} />
                <Text style={styles.pickerText}>اختار صورة</Text>
              </>
            )}
          </Pressable>

          {picked && (
            <>
              <View ref={previewRef} collapsable={false} style={[{ width: 220, height: 220, alignSelf: "center", overflow: "hidden", backgroundColor: "transparent" }, frameStyle(frame), whiteBorder && { borderWidth: 6, borderColor: "#fff" }]}>
                <Image source={{ uri: cutUri || picked.uri }} style={{ width: "100%", height: "100%" }} resizeMode={frame === "full" ? "contain" : "cover"} />
                {!!overlay.trim() && <Text style={{ position: "absolute", bottom: 10, alignSelf: "center", color: "#fff", fontSize: 22, fontWeight: "bold", textShadowColor: "#000", textShadowRadius: 4, textAlign: "center", paddingHorizontal: 8 }}>{overlay}</Text>}
              </View>
              <View style={styles.packRow}>
                {([["full", "ختم كامل"], ["square", "مربع"], ["circle", "دائري"], ["badge", "شارة ونس"]] as const).map(([k, l]) => (
                  <Pressable key={k} onPress={() => setFrame(k)} style={[styles.packChip, frame === k && styles.packChipActive]}>
                    <Text style={[styles.packText, frame === k && styles.packTextActive]}>{l}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => setWhiteBorder((v) => !v)} style={[styles.packChip, whiteBorder && styles.packChipActive]}>
                  <Text style={[styles.packText, whiteBorder && styles.packTextActive]}>حد أبيض</Text>
                </Pressable>
              </View>
              <Pressable style={styles.toggleRow} onPress={() => void startCutout()}>
                <Ionicons name="cut-outline" size={22} color={colors.goldText} />
                <Text style={styles.toggleText}>{cutBusy ? cutMsg : cutUri ? "ختم مفرّغ (اضغط للرجوع للأصل)" : "ختم مفرّغ شيل الخلفية تلقائي"}</Text>
                {cutBusy && <ActivityIndicator color={colors.goldText} />}
              </Pressable>
              {!cutBusy && !!cutMsg && !cutUri && <Text style={{ color: colors.muted, textAlign: "center", fontSize: 12 }}>{cutMsg}</Text>}
              {cutWeb && <View pointerEvents="none" style={{ position: "absolute", width: 96, height: 96, opacity: 0.02 }}><WebView ref={cutRef} originWhitelist={["*"]} source={{ html: buildCutoutHtml(), baseUrl: "https://localhost/" }} onMessage={(e) => onCutMsg(e.nativeEvent.data)} onError={() => void runNative()} onRenderProcessGone={() => void runNative()} javaScriptEnabled domStorageEnabled /></View>}
              <TextInput value={overlay} onChangeText={setOverlay} placeholder="كتابة فوق الختم (اختياري)" placeholderTextColor={colors.muted} style={styles.input} maxLength={24} />
              <Pressable style={styles.toggleRow} onPress={() => void toggleSoundRecord()}>
                <Ionicons name={recordingSound ? "stop-circle" : "mic-outline"} size={22} color={colors.goldText} />
                <Text style={styles.toggleText}>{recordingSound ? "بسجّل… (لحد 3 ثواني)" : soundUri ? "اتسجّل صوت للختم (اضغط لإعادة التسجيل)" : "ختم بصوت سجّل صوت قصير"}</Text>
              </Pressable>
              <TextInput value={packName} onChangeText={setPackName} placeholder="حزمة باسم تختاره (اختياري، الافتراضي أختامي)" placeholderTextColor={colors.muted} style={styles.input} maxLength={30} />
            </>
          )}
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="اسم الختم (مثال: ونسّتني)"
            placeholderTextColor={colors.muted}
            style={styles.input}
            maxLength={60}
          />

          <Pressable style={styles.toggleRow} onPress={() => setMakePublic((v) => !v)}>
            <View style={[styles.checkbox, makePublic && styles.checkboxOn]}>
              {makePublic && <Ionicons name="checkmark" size={14} color={colors.ink} />}
            </View>
            <Text style={styles.toggleText}>شاركه في حزمة ونس العامة (يخضع للمراجعة)</Text>
          </Pressable>

          {!!error && <Text style={styles.error}>{error}</Text>}

          <Pressable
            style={[styles.primaryBtn, (!picked || creating) && { opacity: 0.5 }]}
            onPress={createStamp}
            disabled={!picked || creating}
          >
            {creating ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>احفظ الختم</Text>}
          </Pressable>
        </View>

        {/* Packs */}
        <View style={styles.packRow}>
          {[...PACKS, ...Array.from(new Set(stamps.filter((st) => st.owner_id === me && !PACKS.some((p) => p.key === st.pack)).map((st) => st.pack))).map((k) => ({ key: k, label: k }))].map((p) => (
            <Pressable
              key={p.key}
              onPress={() => setPack(p.key)}
              style={[styles.packChip, pack === p.key && styles.packChipActive]}
            >
              <Text style={[styles.packText, pack === p.key && styles.packTextActive]}>{p.label}</Text>
            </Pressable>
          ))}
        </View>

        {loading && <ActivityIndicator color={colors.goldText} />}

        {!loading && visible.length === 0 && (
          <Text style={styles.empty}>مفيش أختام هنا لسه — اصنع أول ختم ليك</Text>
        )}

        <View style={styles.grid}>
          {visible.map((s) => (
            <Pressable key={s.id} style={styles.stampCard} onPress={() => { if (s.sound_url) void playStampSound(s.sound_url); }}>
              <StampImage path={s.image_url} />
              <Text numberOfLines={1} style={styles.stampName}>{s.name}</Text>
              {s.owner_id === me && (
                <View style={styles.stampActions}>
                  <Pressable onPress={() => toggleShare(s)} hitSlop={8}>
                    <Ionicons
                      name={s.is_public ? "earth" : "share-social-outline"}
                      size={16}
                      color={s.is_public ? colors.green : colors.muted}
                    />
                  </Pressable>
                  <Pressable onPress={() => remove(s)} hitSlop={8}>
                    <DrawnIcon name="trash-outline" size={16} color={colors.red} />
                  </Pressable>
                </View>
              )}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </ScreenShell>
  );
}

async function playStampSound(path: string) {
  try {
    const { data } = await supabase.storage.from("chat-media").createSignedUrl(path, 600);
    if (!data?.signedUrl) return;
    const pl = createAudioPlayer({ uri: data.signedUrl });
    pl.play();
    setTimeout(() => { try { pl.remove(); } catch { /* */ } }, 4000);
  } catch { /* */ }
}

function StampImage({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase.storage.from("chat-media").createSignedUrl(path, 3600);
      if (data?.signedUrl && active) setUrl(data.signedUrl);
    })();
    return () => {
      active = false;
    };
  }, [path]);

  if (!url) return <View style={[styles.stampImg, { backgroundColor: colors.surface3 }]} />;
  return <Image source={{ uri: url }} style={styles.stampImg} resizeMode="cover" />;
}

const styles = themedStyles(() => (StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 24, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.border },
  cardTitle: { color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  cardHint: { color: colors.muted, fontSize: 12, textAlign: "right" },
  picker: { height: 140, borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.border, alignItems: "center", justifyContent: "center", gap: 6, overflow: "hidden" },
  pickerText: { color: colors.muted, fontSize: 13 },
  pickedImg: { width: "100%", height: "100%" },
  input: { backgroundColor: colors.surface2, borderRadius: 14, padding: 14, color: colors.text, textAlign: "right", borderWidth: 1, borderColor: colors.border },
  toggleRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  checkboxOn: { backgroundColor: colors.gold, borderColor: colors.goldText },
  toggleText: { color: colors.muted, fontSize: 12, flex: 1, textAlign: "right" },
  primaryBtn: { backgroundColor: colors.gold, height: 50, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  primaryText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 15 },
  packRow: { flexDirection: "row-reverse", gap: 8, flexWrap: "wrap" },
  packChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  packChipActive: { backgroundColor: colors.gold, borderColor: colors.goldText },
  packText: { color: colors.muted, fontSize: 12 },
  packTextActive: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  grid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 10 },
  stampCard: { width: "30%", backgroundColor: colors.surface, borderRadius: 16, padding: 8, gap: 6, borderWidth: 1, borderColor: colors.border, alignItems: "center" },
  stampImg: { width: 72, height: 72, borderRadius: 14 },
  stampName: { color: colors.text, fontSize: 11, textAlign: "center" },
  stampActions: { flexDirection: "row", gap: 12 },
  error: { color: colors.red, fontSize: 12, textAlign: "right" },
  empty: { color: colors.muted, textAlign: "center", marginTop: 20 },
})));