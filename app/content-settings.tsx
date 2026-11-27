import React from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { useContentPrefs, type ContentKind } from "@/lib/content-prefs";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Opt = { key: string; label: string; hint: string; def?: boolean; choices?: [string, string][]; defChoice?: string };
type Cfg = { title: string; owner: Opt[]; viewer: Opt[] };

const WHO: [string, string][] = [["all", "الكل"], ["friends", "الأصدقاء"], ["none", "محدش"]];

const CONFIG: Record<ContentKind, Cfg> = {
  messages: {
    title: "إعدادات الرسائل",
    owner: [
      { key: "whoCanMessage", label: "مين يقدر يبعتلك ونسة", hint: "الباقي بيروح لطلبات الرسائل.", choices: WHO, defChoice: "all" },
      { key: "readReceipts", label: "علامة «اتقرت»", hint: "الطرف التاني يشوف إنك قريت رسالته.", def: true },
      { key: "typing", label: "إظهار «بيكتب...»", hint: "الطرف التاني يشوف إنك بتكتب.", def: true },
      { key: "allowForward", label: "السماح بتحويل رسايلك", hint: "التحويل لشخص تاني.", def: true },
      { key: "disappear", label: "رسايل بتختفي كمان 24 ساعة", hint: "للونسات الجديدة اللي أنت تبدأها.", def: false },
    ],
    viewer: [
      { key: "mediaAuto", label: "تنزيل الصور الواردة تلقائيًا", hint: "على الواي فاي بس.", def: true },
      { key: "filterRequests", label: "تصفية طلبات الرسائل من الغرباء", hint: "الطلبات الغريبة بتتخبى لحد ما تفتحها.", def: true },
      { key: "mutePreview", label: "إخفاء نص الرسالة في الإشعار", hint: "الإشعار يقول «رسالة جديدة» بس.", def: false },
      { key: "archiveAuto", label: "أرشفة المحادثات الصامتة بعد شهر", hint: "بتفضل موجودة في الأرشيف.", def: false },
    ],
  },
  posts: {
    title: "إعدادات المنشورات",
    owner: [
      { key: "whoCanComment", label: "مين يعلّق على منشوراتك", hint: "ينطبق على المنشورات الجديدة.", choices: WHO, defChoice: "all" },
      { key: "allowShare", label: "السماح بمشاركة منشوراتك", hint: "ومشاركتها في القصص.", def: true },
      { key: "allowRemix", label: "السماح بالريمكس", hint: "حد يعمل رد أو ريمكس على منشورك.", def: true },
      { key: "showCounts", label: "إظهار عدد التفاعلات", hint: "لو قفلتها بتشوفها أنت بس.", def: true },
      { key: "allowSave", label: "السماح بحفظ منشوراتك", hint: "الناس تحفظها في مجموعاتها.", def: true },
    ],
    viewer: [
      { key: "hideSeen", label: "إخفاء المنشورات اللي شفتها", hint: "ينزل للأحدث بدل التكرار.", def: false },
      { key: "sensitive", label: "تغبيش المحتوى الحساس", hint: "بتفتحه بضغطة.", def: true },
      { key: "catchUp", label: "خط «وصلت لحد هنا»", hint: "فاصل بعد آخر حاجة شفتها.", def: true },
      { key: "suggested", label: "منشورات مقترحة", hint: "من ناس مش بتتابعهم.", def: true },
    ],
  },
  majlis: {
    title: "إعدادات المجلس",
    owner: [
      { key: "whoCanPost", label: "مين ينشر في مجالسك", hint: "للمجالس اللي أنت صاحبها.", choices: [["all", "كل الأعضاء"], ["mods", "المشرفين"], ["owner", "أنا بس"]], defChoice: "all" },
      { key: "approveJoin", label: "الموافقة على الانضمام", hint: "كل طلب انضمام يستنى موافقتك.", def: false },
      { key: "allowPolls", label: "السماح باستطلاعات الرأي", hint: "الأعضاء ينشروا تصويت.", def: true },
      { key: "pinRules", label: "تثبيت القواعد أعلى المجلس", hint: "تظهر للعضو الجديد.", def: true },
    ],
    viewer: [
      { key: "notifyMajlis", label: "إشعارات المجالس", hint: "للمجالس اللي أنت عضو فيها.", def: true },
      { key: "followTopics", label: "اقتراح مواضيع للمتابعة", hint: "حسب اهتماماتك.", def: true },
      { key: "mutedDigest", label: "ملخص يومي بدل إشعار لكل منشور", hint: "إشعار واحد في اليوم.", def: false },
    ],
  },
  clips: {
    title: "إعدادات الكليبات",
    owner: [
      { key: "whoCanComment", label: "مين يعلّق على كليباتك", hint: "ينطبق على الكليبات الجديدة.", choices: WHO, defChoice: "all" },
      { key: "allowRemix", label: "السماح بالريمكس", hint: "حد يعمل كليب من كليبك.", def: true },
      { key: "allowDownload", label: "السماح بالتنزيل", hint: "حد ينزّل نسخة كليبك.", def: false },
      { key: "showViews", label: "إظهار عدد المشاهدات", hint: "لو قفلتها بتشوفها أنت بس.", def: true },
    ],
    viewer: [
      { key: "loop", label: "إعادة الكليب تلقائيًا", hint: "يلف لحد ما تنزل.", def: true },
      { key: "speed", label: "السرعة الافتراضية", hint: "لكل الكليبات.", choices: [["1", "عادية"], ["1.25", "1.25x"], ["1.5", "1.5x"]], defChoice: "1" },
      { key: "captions", label: "إظهار الترجمة لو متاحة", hint: "تحت الكليب.", def: false },
      { key: "notInterested", label: "تقليل الكليبات المتشابهة", hint: "لما تضغط «مش مهتم».", def: true },
    ],
  },
};

export default function ContentSettingsScreen() {
  useThemeContext();
  const router = useRouter();
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const k = (["messages", "posts", "majlis", "clips"].includes(String(kind)) ? kind : "messages") as ContentKind;
  const cfg = CONFIG[k];
  const { vals, set } = useContentPrefs(k);
  const renderOpt = (o: Opt, i: number) => (
    <View key={o.key} style={[styles.row, i > 0 && styles.sub, { flexDirection: "column", alignItems: "stretch" }]}>
      <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>{o.label}</Text>
          <Text style={styles.hint}>{o.hint}</Text>
        </View>
        {!o.choices && (
          <Switch value={(vals[o.key] as boolean | undefined) ?? !!o.def} onValueChange={(v) => set(o.key, v)} trackColor={{ true: colors.gold, false: colors.border }} thumbColor={((vals[o.key] as boolean | undefined) ?? !!o.def) ? colors.ink : colors.text} />
        )}
      </View>
      {o.choices && (
        <View style={styles.chips}>
          {o.choices.map(([v, l]) => {
            const on = ((vals[o.key] as string | undefined) ?? o.defChoice) === v;
            return (
              <Pressable key={v} onPress={() => set(o.key, v)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                <Text style={[styles.chipTx, on && styles.chipTxOn]}>{l}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
  return (
    <ScreenShell>
      <View style={styles.top}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={12}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>{cfg.title}</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}>
        <Text style={styles.sec}>صاحب المحتوى (أنت)</Text>
        <View style={styles.card}>{cfg.owner.map(renderOpt)}</View>
        <Text style={styles.sec}>الطرف التاني (المشاهد)</Text>
        <View style={styles.card}>{cfg.viewer.map(renderOpt)}</View>
        <Text style={styles.hint}>إعداداتك بتتحفظ على حسابك وبتتزامن بين أجهزتك.</Text>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    top: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", flex: 1, textAlign: "right" },
    sec: { color: colors.muted, fontSize: 12, textAlign: "right" },
    card: { backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 6 },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, padding: 12 },
    sub: { borderTopWidth: 0.5, borderTopColor: colors.border },
    label: { color: colors.text, fontSize: 14, textAlign: "right", fontFamily: "Cairo_700Bold" },
    hint: { color: colors.muted, fontSize: 11.5, textAlign: "right", lineHeight: 17 },
    chips: { flexDirection: "row-reverse", gap: 8, marginTop: 8, flexWrap: "wrap" },
    chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2 },
    chipOn: { borderColor: colors.goldText, backgroundColor: colors.gold },
    chipTx: { color: colors.text, fontSize: 12.5, fontFamily: "Cairo_700Bold" },
    chipTxOn: { color: colors.ink },
  }),
);
