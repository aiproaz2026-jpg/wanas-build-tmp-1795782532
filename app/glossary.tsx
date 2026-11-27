import React, { useMemo, useState } from "react";
import { IText } from "@/components/app-icon";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { ScrollView } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

/**
 * قاموس ونس — القسم 34 من دليل الهوية: أسماء ونس ومعانيها.
 * كل اسم هنا هو الاسم الرسمي المستخدم في التطبيق نفسه (مش ترجمة ولا اسم عام).
 */
type Term = { word: string; emoji: string; meaning: string; where?: string };

const TERMS: Term[] = [
  { word: "ونسة", emoji: "🪶", meaning: "المحادثة الخاصة بين شخصين — كل رسالة ورد وتفاعل وتثبيت.", where: "قائمة الرسائل" },
  { word: "رنّة", emoji: "📞", meaning: "المكالمة الصوتية بينك وبين صاحبك.", where: "من الونسة أو من الركن" },
  { word: "وش لوش", emoji: "🎥", meaning: "مكالمة الفيديو — وشك في وش صاحبك.", where: "من الونسة أو من الركن" },
  { word: "المجلس", emoji: "🏛", meaning: "غرفة صوت عامة أو خاصة، بكرسي كلام وطلبات كلام وتصفيق.", where: "تبويب المجالس" },
  { word: "المدرّج", emoji: "🪑", meaning: "المكان اللي بيقعد فيه المستمعين في المجلس.", where: "جوّه المجلس" },
  { word: "الشّلة", emoji: "🤝", meaning: "مجموعة من ٣ لـ١٥ صاحب ليهم ألبوم ومجلس خاص.", where: "المميزات الإضافية" },
  { word: "اللقطة", emoji: "🎬", meaning: "الفيديو في ونس — بمقاسين 9:16 و16:9.", where: "تبويب اللقطات" },
  { word: "الحقيبة", emoji: "🎒", meaning: "اللي بتشيل منه وتبعت: صورة، فيديو، ملف، موقع، صوت، استفتاء، ختم.", where: "جوّه الونسة" },
  { word: "الختم", emoji: "🪧", meaning: "رد أو تنبيه بشكل ختم بلونه — أختام التفاعل التسعة وأختام التنبيهات.", where: "الرسائل والتنبيهات" },
  { word: "الصفاء", emoji: "✨", meaning: "وضع بيخفي كل الأزرار عشان تتفرج على اللقطة على نظافة.", where: "مشغّل اللقطات" },
  { word: "الركن", emoji: "🏠", meaning: "الملف الشخصي: صورتك، حالتك، أوسمتك، وبطاقتك.", where: "تبويب ركن" },
  { word: "الدليل", emoji: "📖", meaning: "قائمة كل حاجة في ونس — الإعدادات والمميزات الإضافية.", where: "تبويب الدليل" },
  { word: "جديد ونس", emoji: "🆕", meaning: "صفحة تحديثات البرنامج — بنقول فيها الجديد بصراحة.", where: "الدليل" },
  { word: "هدوء الصلاة", emoji: "🕌", meaning: "مواقيت الصلاة والتقويم الهجري وتنبيه بصوت ونس.", where: "المميزات الإضافية" },
  { word: "كبسولة الذكرى", emoji: "💌", meaning: "رسالة بتتقفل وتتفتح بعد سنة أو أي مدة تختارها.", where: "المميزات الإضافية" },
  { word: "ونسة الصباح", emoji: "☀", meaning: "سؤال يومي بتجاوب عليه مرة في اليوم، وردود الجميع بتتشجع.", where: "الرئيسية" },
  { word: "حدود صحية", emoji: "🌿", meaning: "حد يومي، «ارتاح شوية»، وساعات هادئة تحترم وقتك.", where: "الدليل" },
  { word: "بطاقة شكر", emoji: "💌", meaning: "كرت شكر بنص قصير وصوت لصاحب منشور.", where: "على كل منشور" },
  { word: "وسام الأسبوع", emoji: "⭐", meaning: "نجم الأسبوع · المجلس الذهبي · الونيس — كل جمعة.", where: "الأوسمة" },
  { word: "لوحة الإشراف", emoji: "🛡", meaning: "طوابير البلاغات وسجل التدقيق للإدارة.", where: "الدليل ← الأمان والبلاغات" },
];

export default function GlossaryScreen() {
  useThemeContext();
  const router = useRouter();
  const [q, setQ] = useState("");

  const list = useMemo(() => {
    const needle = q.trim();
    if (!needle) return TERMS;
    return TERMS.filter((t) => t.word.includes(needle) || t.meaning.includes(needle));
  }, [q]);

  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/guide"))} hitSlop={12}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>قاموس ونس</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 60 }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="دوّر على اسم…"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />

        {list.map((t) => (
          <View key={t.word} style={styles.card}>
            <View style={styles.head}>
              <IText style={styles.emoji}>{t.emoji}</IText>
              <Text style={styles.word}>{t.word}</Text>
            </View>
            <Text style={styles.meaning}>{t.meaning}</Text>
            {!!t.where && <Text style={styles.where}>مكانها: {t.where}</Text>}
          </View>
        ))}

        {list.length === 0 && <Text style={styles.empty}>مفيش اسم بالشكل ده. جرّب كلمة تانية.</Text>}

        <Text style={styles.note}>
          دي الأسماء الرسمية في ونس — مكتوبة زي ما هي جوه التطبيق، عشان الكل يتكلم بنفس اللغة.
        </Text>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, color: colors.text, fontSize: 13, textAlign: "right", backgroundColor: colors.surface },
    card: { backgroundColor: colors.surface, borderRadius: 20, padding: 14, gap: 6, borderWidth: 1, borderColor: colors.border },
    head: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
    emoji: { fontSize: 18 },
    word: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    meaning: { color: colors.text, fontSize: 12.5, textAlign: "right", lineHeight: 20 },
    where: { color: colors.muted, fontSize: 10.5, textAlign: "right" },
    empty: { color: colors.muted, fontSize: 12, textAlign: "right" },
    note: { color: colors.muted, fontSize: 10.5, textAlign: "right", lineHeight: 17, marginTop: 8 },
  }),
);
