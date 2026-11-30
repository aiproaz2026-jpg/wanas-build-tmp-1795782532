import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Constants from "expo-constants";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/sound-pressable";
import { DrawnIcon } from "@/components/premium-ui";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { SettingsSearch } from "@/components/settings-search";
import { copyText } from "@/lib/copy-text";
import { myProfileLink } from "@/lib/links";
import { shareWanas } from "@/lib/share";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Row = { icon: string; title: string; sub: string; onPress: () => void };

/** إعدادات ركنك: كل اللي يخص ملفك في مكان واحد + رابط ركنك مع زر نسخ. */
export default function ProfileSettingsScreen() {
  useThemeContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [uid, setUid] = useState<string | null>(null);
  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => setUid(data.user?.id ?? null));
  }, []);
  const [link, setLink] = useState("");
  useEffect(() => { if (uid) void myProfileLink().then(setLink); }, [uid]);

  const rows: Row[] = [
    { icon: "create-outline", title: "عدّل ركنك", sub: "الاسم والصورة والغلاف والنبذة", onPress: () => router.push("/(tabs)/profile?edit=1" as never) },
    { icon: "shield-checkmark-outline", title: "التوثيق وشارات ونس", sub: "اطلب الشارة أو شوف حالة طلبك", onPress: () => router.push("/verification" as never) },
    { icon: "eye-outline", title: "شوف ركنك زي ما بيظهر للناس", sub: "بالظبط اللي بيشوفه زوّارك", onPress: () => uid && router.push({ pathname: "/user/[id]", params: { id: uid } } as never) },
    { icon: "lock-closed-outline", title: "الخصوصية والقفل", sub: "مين يشوف إيه، وقفل التطبيق", onPress: () => router.push("/privacy" as never) },
    { icon: "search-outline", title: "دوّر في منشوراتك", sub: "ابحث في كل اللي نشرته", onPress: () => router.push("/(tabs)/profile" as never) },
    { icon: "share-social-outline", title: "شارك ركنك", sub: "ابعت رابط ركنك لأي حد", onPress: () => { if (link) void shareWanas({ message: `ركني على ونس:\n${link}` }); } },
    { icon: "person-add-outline", title: "ادعُ ناس يتواصلوا معاك", sub: "رابط دعوة لركنك", onPress: () => { if (link) void shareWanas({ message: `تعالى نتواصل على ونس:\n${link}` }); } },
  ];
  const more: Row[] = [
    { icon: "eye-off-outline", title: "الزوار", sub: "مين زار ركنك", onPress: () => router.push("/visitors" as never) },
    { icon: "qr-code-outline", title: "بطاقتي", sub: "كود يفتح ركنك بمسحة", onPress: () => router.push("/my-card" as never) },
    { icon: "stats-chart-outline", title: "لوحة المعلومات", sub: "أرقام منشوراتك ومتابعينك", onPress: () => router.push("/creator" as never) },
    { icon: "trophy-outline", title: "إنجازاتي", sub: "أوسمتك ومحطاتك", onPress: () => router.push("/medals" as never) },
    { icon: "time-outline", title: "في مثل هذا اليوم", sub: "ذكرياتك من السنين اللي فاتت", onPress: () => router.push("/on-this-day" as never) },
  ];

  const render = (r: Row) => (
    <Pressable key={r.title} style={styles.row} onPress={r.onPress} accessibilityRole="button" accessibilityLabel={r.title}>
      <DrawnIcon name={r.icon as never} size={22} color={colors.goldText} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{r.title}</Text>
        <Text style={styles.sub}>{r.sub}</Text>
      </View>
    </Pressable>
  );

  return (
    <ScreenShell>
      <Header title="إعدادات ركنك" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 30 + insets.bottom }}>
        <SettingsSearch />
        {rows.map(render)}
        <Text style={styles.section}>أكتر من كده</Text>
        {more.map(render)}
        <Text style={styles.section}>رابط ركنك</Text>
        <View style={styles.linkCard}>
          <Text style={styles.linkHint}>أي حد يفتح الرابط ده بيوصل لركنك في ونس.</Text>
          <Text style={styles.linkText} selectable numberOfLines={3}>{link || "…"}</Text>
          <Pressable style={styles.copyBtn} onPress={() => void copyText(link)} accessibilityRole="button" accessibilityLabel="انسخ الرابط">
            <Text style={styles.copyTx}>انسخ الرابط</Text>
          </Pressable>
        </View>
        <Text style={styles.verTx} selectable>{`نسخة ونس ${Constants.expoConfig?.version ?? ""} · بيلد ${Constants.expoConfig?.android?.versionCode ?? ""}`}</Text>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    verTx: { color: colors.muted, fontSize: 12, textAlign: "center", marginTop: 8, fontFamily: "Cairo_400Regular" },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 14, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, paddingVertical: 14, minHeight: 60 },
    title: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    sub: { color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 2 },
    section: { color: colors.goldText, fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", marginTop: 14 },
    linkCard: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 10 },
    linkHint: { color: colors.muted, fontSize: 12, textAlign: "right" },
    linkText: { color: colors.text, fontSize: 13, textAlign: "left" },
    copyBtn: { backgroundColor: colors.gold, borderRadius: 14, minHeight: 48, alignItems: "center", justifyContent: "center" },
    copyTx: { color: colors.ink, fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  }),
);
