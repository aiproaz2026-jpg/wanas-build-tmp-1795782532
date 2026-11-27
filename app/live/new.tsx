import { ScheduleField, type ScheduleValue } from "@/components/schedule-field";
import { deviceTimeZone, formatLocal } from "@/lib/timezones";
import { CameraView, useCameraPermissions } from "expo-camera";
import { startActiveCall } from "@/lib/active-call";
import React, { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { createCouncil, type CouncilRoom } from "@/lib/councils";
import { errorMessage } from "@/lib/errors";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

const VIS: { key: CouncilRoom["visibility"]; label: string }[] = [
  { key: "public", label: "للجميع" },
  { key: "followers", label: "للأصدقاء/المتابعين" },
  { key: "private", label: "لي أنا بس (تجربة)" },
];

/** إعدادات البث المباشر — بتفتح غرفة جوه التطبيق (Jitsi داخل WebView) وبتبدأها فورًا. */
export default function LiveSettingsScreen() {
  useThemeContext();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [visibility, setVisibility] = useState<CouncilRoom["visibility"]>("public");
  const [cameraOn, setCameraOn] = useState(true);
  const [front, setFront] = useState(true);
  const [count, setCount] = useState<number | null>(null);
  const [camPerm, requestCam] = useCameraPermissions();
  const [record, setRecord] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sched, setSched] = useState<ScheduleValue>({ iso: null, tz: deviceTimeZone() });

  function start() {
    if (busy || count !== null) return;
    if (!title.trim()) return Alert.alert("اكتب عنوان", "العنوان بيظهر للمتابعين.");
    if (sched.iso) { void doStart(); return; }
    if (cameraOn && !camPerm?.granted) { void requestCam(); return; }
    let n = 3;
    setCount(n);
    const t = setInterval(() => {
      n -= 1;
      if (n <= 0) { clearInterval(t); setCount(null); void doStart(); }
      else setCount(n);
    }, 1000);
  }

  async function doStart() {
    if (busy) return;
    if (!title.trim()) return Alert.alert("اكتب عنوان", "العنوان بيظهر للناس قبل ما يدخلوا.");
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("الجلسة انتهت — سجّل دخولك تاني");
      if (sched.iso) {
        if (new Date(sched.iso).getTime() < Date.now() + 60000) throw new Error("اختار وقت في المستقبل");
        await createCouncil({ hostId: uid, title, description: desc, visibility, isRecorded: record, scheduledAt: sched.iso });
        Alert.alert("البث اتجدول ✅", `هيبدأ ${formatLocal(sched.iso)} بتوقيتك.`);
        router.back();
        return;
      }
      const room = await createCouncil({ hostId: uid, title, description: desc, visibility, isRecorded: record });
      await supabase.from("majlis_rooms").update({ is_live: true }).eq("id", room.id);
      // إشعار لمتابعيني (أول ٣٠٠) إن البث بدأ — الغرف العامة بس
      if (visibility === "public") {
        try {
          const { data: fl } = await supabase.from("follows").select("follower_id").eq("followed_id", uid).limit(300);
          const rows = (fl ?? []).map((f: { follower_id: string }) => ({ recipient_id: f.follower_id, actor_id: uid, kind: "live", payload: { council_id: room.id, title: title.trim().slice(0, 80) } }));
          if (rows.length) await supabase.from("notifications").insert(rows);
        } catch { /* الإشعار اختياري */ }
      }
      startActiveCall({ kind: "council", room: String(room.id), name: title.trim(), video: cameraOn });
      router.replace(`/council/${room.id}`);
    } catch (e) {
      Alert.alert("مقدرناش نبدأ البث", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenShell>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.iconBtn}>
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>إعدادات البث المباشر</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}>
        <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="عنوان البث" placeholderTextColor={colors.muted} maxLength={80} textAlign="right" />
        <TextInput style={[styles.input, { minHeight: 80, textAlignVertical: "top" }]} value={desc} onChangeText={setDesc} placeholder="وصف (اختياري)" placeholderTextColor={colors.muted} multiline textAlign="right" />
        <Text style={styles.label}>مين يشوف البث</Text>
        <View style={styles.chips}>
          {VIS.map((v) => (
            <Pressable key={v.key} onPress={() => setVisibility(v.key)} style={[styles.chip, visibility === v.key && styles.chipOn]}>
              <Text style={[styles.chipText, visibility === v.key && styles.chipTextOn]}>{v.label}</Text>
            </Pressable>
          ))}
        </View>
        <ScheduleField value={sched} onChange={setSched} label="جدولة البث" />
        {cameraOn && camPerm?.granted && !sched.iso ? (
          <View style={styles.preview}>
            <CameraView style={StyleSheet.absoluteFill} facing={front ? "front" : "back"} />
            <Pressable style={styles.flip} onPress={() => setFront((f) => !f)} accessibilityLabel="قلب الكاميرا">
              <Ionicons name="camera-reverse-outline" size={22} color="#fff" />
            </Pressable>
            {count !== null && <View style={styles.countWrap}><Text style={styles.countText}>{count}</Text></View>}
          </View>
        ) : null}
        <View style={styles.row}>
          <Switch value={cameraOn} onValueChange={setCameraOn} />
          <Text style={styles.rowText}>بث بالكاميرا (فيديو)</Text>
        </View>
        <View style={styles.row}>
          <Switch value={record} onValueChange={setRecord} />
          <Text style={styles.rowText}>تسجيل البث</Text>
        </View>
        <Pressable style={[styles.go, busy && { opacity: 0.6 }]} onPress={start} disabled={busy}>
          {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.goText}>{sched.iso ? "جدوِل البث" : "ابدأ البث الآن"}</Text>}
        </Pressable>
        <Text style={styles.hint}>البث بيشتغل جوه ونس. هيتطلب إذن الكاميرا والميكروفون مرة واحدة، وفيه عدّ تنازلي 3-2-1 قبل ما يبدأ.</Text>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    top: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
    iconBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", fontWeight: "bold", flex: 1, textAlign: "right" },
    input: { backgroundColor: colors.surface, borderRadius: 16, padding: 14, color: colors.text, fontSize: 15, borderWidth: 1, borderColor: colors.border, minHeight: 52 },
    label: { color: colors.muted, fontSize: 12, textAlign: "right" },
    chips: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.surface3, borderWidth: 1, borderColor: colors.border },
    chipOn: { backgroundColor: colors.gold, borderColor: colors.goldText },
    chipText: { color: colors.text, fontSize: 13 },
    chipTextOn: { color: colors.ink, fontWeight: "bold" },
    row: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", minHeight: 52, backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border },
    rowText: { color: colors.text, fontSize: 15 },
    go: { minHeight: 56, borderRadius: 18, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    goText: { color: colors.ink, fontSize: 16, fontWeight: "bold", fontFamily: "Cairo_700Bold" },
    preview: { height: 260, borderRadius: 20, overflow: "hidden", backgroundColor: "#000" },
    flip: { position: "absolute", top: 8, left: 8, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
    countWrap: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.45)" },
    countText: { color: "#fff", fontSize: 96, fontWeight: "800" },
    hint: { color: colors.muted, fontSize: 11, textAlign: "right" },
  }),
);
