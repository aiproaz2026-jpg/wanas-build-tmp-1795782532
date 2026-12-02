import React, { useCallback, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { AppIcon } from "@/components/app-icon";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

export type ModStatus = {
  ban: { until: string | null; permanent: boolean } | null;
  cases: { id: string; kind: string; state: string; level: string | null; category: string | null; appeal: string; at: string }[];
};

const KIND: Record<string, string> = { post: "منشورك", story: "لقطتك", public_story: "الكليب بتاعك" };

export function banLine(b: NonNullable<ModStatus["ban"]>): string {
  if (b.permanent || !b.until) return "حسابك واقف لحد ما فريق الإشراف يراجعه.";
  const d = new Date(b.until).toLocaleString("ar-EG-u-nu-latn", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return `مش هتقدر تنشر أو تعلّق لحد ${d}.`;
}

export function useModStatus() {
  const [st, setSt] = useState<ModStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("mod_my_status");
    if (!error && data) setSt(data as ModStatus);
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  return { st, loading, reload: load };
}

/** شريط صغير في الرئيسية: بيظهر بس لو في حظر شغّال أو محتوى اتخبّى. */
export function ModNoticeBanner() {
  const router = useRouter();
  const { st } = useModStatus();
  if (!st || (!st.ban && st.cases.length === 0)) return null;
  return (
    <Pressable style={s.banner} onPress={() => router.push("/mod-notice" as never)} accessibilityRole="button">
      <AppIcon name="shield" size={22} />
      <View style={{ flex: 1 }}>
        <Text style={s.bannerT}>{st.ban ? "حسابك متوقف مؤقتًا" : "فيه محتوى اتخبّى"}</Text>
        <Text style={s.bannerS}>{st.ban ? banLine(st.ban) : "دوس تشوف السبب وتقدّم اعتراض."}</Text>
      </View>
    </Pressable>
  );
}

/** الشاشة الكاملة: حالة الحظر + المحتوى المخفي + زرار الاعتراض. */
export function ModNoticePanel() {
  const { st, loading, reload } = useModStatus();
  const [openId, setOpenId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (id: string) => {
    setBusy(true);
    const { error } = await supabase.rpc("mod_appeal", { p_case: id, p_text: text.trim() });
    setBusy(false);
    if (error) { Alert.alert("مش تم", error.message.includes("already") ? "الاعتراض اتبعت قبل كده." : "جرّب تاني بعد شوية."); return; }
    setOpenId(null); setText(""); await reload();
    Alert.alert("اتبعت", "هنراجع اعتراضك ونبلّغك.");
  };
  if (loading) return <ActivityIndicator color={colors.goldText} style={{ marginTop: 30 }} />;
  if (!st || (!st.ban && st.cases.length === 0)) return <Text style={s.empty}>مفيش حاجة عليك. حسابك تمام.</Text>;
  return (
    <View style={{ gap: 12 }}>
      {!!st.ban && (
        <View style={s.card}>
          <Text style={s.title}>حسابك متوقف مؤقتًا</Text>
          <Text style={s.body}>{banLine(st.ban)}</Text>
          <Text style={s.meta}>تقدر تتصفح عادي. الحظر بيمنع النشر والتعليق والرسايل بس.</Text>
        </View>
      )}
      {st.cases.map((c) => (
        <View key={c.id} style={s.card}>
          <Text style={s.title}>{KIND[c.kind] ?? "المحتوى"} اتخبّى</Text>
          <Text style={s.body}>
            {c.state === "hidden" ? "اتخبّى لحد المراجعة، ومن غير حظر." : c.state === "banned" ? "اتخبّى ووقفنا الحساب مؤقتًا." : "اتخبّى وحسابك واقف لحد المراجعة."}
          </Text>
          {c.appeal === "pending" ? (
            <Text style={s.meta}>الاعتراض اتبعت. بنراجعه.</Text>
          ) : c.appeal === "rejected" ? (
            <Text style={s.meta}>راجعنا اعتراضك والقرار فضل زي ما هو.</Text>
          ) : openId === c.id ? (
            <View style={{ gap: 8 }}>
              <TextInput value={text} onChangeText={setText} placeholder="قولنا ليه شايفها غلطة (اختياري)" placeholderTextColor={colors.muted}
                multiline maxLength={500} style={s.input} textAlign="right" />
              <View style={s.row}>
                <Pressable style={s.primary} disabled={busy} onPress={() => void send(c.id)}>
                  <Text style={s.primaryT}>{busy ? "بيتبعت..." : "ابعت الاعتراض"}</Text>
                </Pressable>
                <Pressable style={s.ghost} onPress={() => setOpenId(null)}><Text style={s.ghostT}>إلغاء</Text></Pressable>
              </View>
            </View>
          ) : (
            <Pressable style={s.primary} onPress={() => { setOpenId(c.id); setText(""); }} accessibilityRole="button">
              <Text style={s.primaryT}>قدّم اعتراض</Text>
            </Pressable>
          )}
        </View>
      ))}
    </View>
  );
}

const s = themedStyles(() => StyleSheet.create({
  banner: { flexDirection: "row-reverse", alignItems: "center", gap: 10, padding: 12, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.red, marginBottom: 10 },
  bannerT: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 13.5, textAlign: "right" },
  bannerS: { color: colors.muted, fontFamily: "Cairo_400Regular", fontSize: 12, textAlign: "right" },
  card: { backgroundColor: colors.surface, borderRadius: 20, padding: 14, gap: 8, borderWidth: 1, borderColor: colors.border },
  title: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 14, textAlign: "right" },
  body: { color: colors.text, fontFamily: "Cairo_400Regular", fontSize: 13, textAlign: "right", lineHeight: 21 },
  meta: { color: colors.muted, fontFamily: "Cairo_400Regular", fontSize: 11.5, textAlign: "right" },
  empty: { color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 30 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 10, color: colors.text, fontSize: 13, minHeight: 70, textAlignVertical: "top" },
  row: { flexDirection: "row-reverse", gap: 8 },
  primary: { backgroundColor: colors.goldText, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 18, alignItems: "center", alignSelf: "flex-end" },
  primaryT: { color: "#1A1206", fontSize: 13, fontFamily: "Cairo_700Bold" },
  ghost: { borderRadius: 999, paddingVertical: 10, paddingHorizontal: 18, borderWidth: 1, borderColor: colors.border },
  ghostT: { color: colors.text, fontSize: 13 },
}));
