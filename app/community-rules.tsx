import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ScreenShell } from "@/components/wanas-ui";
import { AppIcon } from "@/components/app-icon";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

export const RULES_KEY = "wanas.rules.accepted.v1";

const RULES: { icon: string; title: string; body: string }[] = [
  { icon: "heart", title: "احترام الناس", body: "ممنوع الشتيمة والتنمر والتهديد والتحرش. اختلف براحتك لكن بأدب." },
  { icon: "shield", title: "الأمان", body: "ممنوع المحتوى اللي بيشجّع على العنف أو إيذاء النفس أو الاحتيال أو النصب." },
  { icon: "lock", title: "الخصوصية", body: "ماتنشرش بيانات حد أو صوره أو رسايله من غير إذنه." },
  { icon: "doc", title: "حقوق الغير", body: "انشر اللي بتملكه أو اللي ليك حق فيه، وانسب الحاجة لصاحبها." },
  { icon: "flag_eg", title: "المحتوى العام", body: "المنشورات والتعليقات والقصص والفيديوهات والمجالس بتتفحص تلقائيًا." },
];

const HOW = [
  { icon: "search", t: "الفحص التلقائي", b: "بيتم على المحتوى العام بس: المنشورات والتعليقات والقصص والفيديوهات والمجالس. بيدوّر على ألفاظ ومخالفات واضحة." },
  { icon: "lock", t: "الرسايل الخاصة", b: "الرسايل الخاصة عمرها ما بتتفحص. بتتراجع بس لو اللي استلمها قدّم بلاغ، وبنراجع الرسايل المبلّغ عنها بس مش المحادثة كلها." },
  { icon: "flag_eg", t: "البلاغات", b: "أي حد يقدر يبلّغ عن محتوى أو شخص، والإشراف بيراجع ويرد." },
  { icon: "clock", t: "التقييد المؤقت", b: "المخالفة المتكررة ممكن تتسبب في تقييد مؤقت لحسابك لحد تاريخ معين، وبتشوفه هنا." },
];

export default function CommunityRules() {
  useThemeContext();
  const router = useRouter();
  const { first } = useLocalSearchParams<{ first?: string }>();
  const [accepted, setAccepted] = useState<boolean | null>(null);
  const [restr, setRestr] = useState<{ until: string | null; reason: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(RULES_KEY).then((v) => setAccepted(!!v), () => setAccepted(false));
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data } = await supabase.from("user_restrictions").select("until, reason").eq("user_id", auth.user.id).maybeSingle();
      if (data && (!data.until || new Date(data.until) > new Date())) setRestr(data);
    })();
  }, []);

  async function accept() {
    setBusy(true);
    const at = new Date().toISOString();
    await AsyncStorage.setItem(RULES_KEY, at).catch(() => undefined);
    await supabase.auth.updateUser({ data: { rules_accepted_at: at } }).catch(() => undefined);
    setBusy(false);
    setAccepted(true);
    if (first) router.back();
  }

  return (
    <ScreenShell>
      <View style={s.top}>
        {!first || accepted ? (
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/guide"))} hitSlop={10}>
            <Ionicons name="arrow-forward" size={24} color={colors.text} />
          </Pressable>
        ) : <View style={{ width: 24 }} />}
        <Text style={s.title}>قواعد المجتمع</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
        {restr && (
          <View style={[s.card, { borderColor: "#ED5565" }]}>
            <Text style={s.cardTitle}>حسابك متقيّد مؤقتًا</Text>
            <Text style={s.body}>{restr.reason ?? "بسبب مخالفة لقواعد المجتمع."}{restr.until ? ` لحد ${new Date(restr.until).toLocaleDateString("ar-EG-u-nu-latn")}.` : ""}</Text>
          </View>
        )}
        {RULES.map((r) => (
          <View key={r.title} style={s.card}>
            <AppIcon name={r.icon} size={38} />
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{r.title}</Text>
              <Text style={s.body}>{r.body}</Text>
            </View>
          </View>
        ))}
        <Text style={s.sec}>إزاي بنطبّق القواعد</Text>
        {HOW.map((h) => (
          <View key={h.t} style={s.card}>
            <AppIcon name={h.icon} size={34} />
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{h.t}</Text>
              <Text style={s.body}>{h.b}</Text>
            </View>
          </View>
        ))}
        {accepted === false || first ? (
          <Pressable style={s.btn} onPress={accept} disabled={busy || accepted === true}>
            {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={s.btnText}>{accepted ? "وافقت" : "قرأت وموافق"}</Text>}
          </Pressable>
        ) : null}
        <Pressable onPress={() => router.push("/safety")}><Text style={s.link}>بلّغ عن محتوى أو شخص</Text></Pressable>
      </ScrollView>
    </ScreenShell>
  );
}

const s = themedStyles(() =>
  StyleSheet.create({
    top: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 8 },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_900Black", fontWeight: "900" },
    card: { flexDirection: "row-reverse", alignItems: "center", gap: 12, padding: 14, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    cardTitle: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 15, textAlign: "right" },
    body: { color: colors.muted, fontFamily: "Cairo_400Regular", fontSize: 13, lineHeight: 21, textAlign: "right" },
    sec: { color: colors.text, fontFamily: "Cairo_900Black", fontSize: 16, textAlign: "right", marginTop: 8 },
    btn: { height: 50, borderRadius: 25, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center", marginTop: 8 },
    btnText: { color: colors.ink, fontFamily: "Cairo_900Black", fontSize: 16 },
    link: { color: colors.goldText, textAlign: "center", fontFamily: "Cairo_700Bold", marginTop: 8 },
  }),
);
