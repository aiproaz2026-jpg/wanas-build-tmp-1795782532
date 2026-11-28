import { setSfxEnabled, setSfxQuiet, playSfx } from "@/lib/sfx";
import React, { useState } from "react";
import { IText } from "@/components/app-icon";
import { AppIcon } from "@/components/app-icon";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import {
  isUiSoundQuiet,
  isUiSoundsEnabled,
  playUiSound,
  setUiSoundQuiet,
  setUiSoundsEnabled,
  type UiSoundName,
} from "@/lib/ui-sounds";

/**
 * الأصوات والاهتزاز — كل صوت في ونس بيتظبط من هنا، وكل صوت بيتسمع قبل ما تختار.
 * الأصوات من عيلة واحدة (نغمة دافئة بطابع شرقي خفيف) وكلها من صنع التطبيق.
 */
const GROUPS: { title: string; items: { name: UiSoundName; label: string; hint: string }[] }[] = [
  {
    title: "الأساسيات",
    items: [
      { name: "tap", label: "ضغطة زرار", hint: "كل زرار في التطبيق" },
      { name: "toggle", label: "مفتاح تشغيل/إيقاف", hint: "المفاتيح والاختيارات" },
      { name: "nav", label: "تنقّل", hint: "تبويب أو شاشة جديدة" },
      { name: "back", label: "رجوع", hint: "الخروج من شاشة" },
      { name: "menu", label: "ضغطة مطوّلة", hint: "فتح قائمة أو خيارات" },
    ],
  },
  {
    title: "الونسة والمشاركة",
    items: [
      { name: "send", label: "إرسال رسالة", hint: "لما رسالتك تطلع" },
      { name: "receive", label: "وصول رسالة", hint: "لما حد يبعتلك" },
      { name: "share", label: "مشاركة", hint: "شير منشور أو ركن" },
      { name: "like", label: "تفاعل", hint: "قلب أو ونس" },
      { name: "record-start", label: "بداية تسجيل صوت", hint: "الفويس" },
      { name: "record-stop", label: "نهاية تسجيل صوت", hint: "الفويس" },
    ],
  },
  {
    title: "الحالة والتحديث",
    items: [
      { name: "refresh", label: "تحديث", hint: "سحب لتحميل الجديد" },
      { name: "done", label: "خلص التحديث", hint: "لما الجديد يوصل" },
      { name: "success", label: "نجاح", hint: "حفظ أو رفع كمل" },
      { name: "error", label: "خطأ", hint: "لما حاجة متتمّش" },
      { name: "notify", label: "إشعار", hint: "تنبيه جديد" },
      { name: "open", label: "فتح شيت", hint: "نافذة من تحت" },
      { name: "close", label: "قفل شيت", hint: "قفل النافذة" },
    ],
  },
];

export default function SoundsScreen() {
  useThemeContext();
  const router = useRouter();
  const [enabled, setEnabled] = useState(() => isUiSoundsEnabled());
  const [quiet, setQuiet] = useState(() => isUiSoundQuiet());

  function toggleEnabled(next: boolean) {
    setEnabled(next);
    setUiSoundsEnabled(next);
    setSfxEnabled(next);
    if (next) playUiSound("toggle", { force: true });
  }

  function toggleQuiet(next: boolean) {
    setQuiet(next);
    setUiSoundQuiet(next);
    setSfxQuiet(next);
    if (!next) playUiSound("toggle", { force: true });
  }

  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/guide"))} hitSlop={10}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <IText style={styles.title}>الأصوات والاهتزاز</IText>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 60 }}>
        <View style={styles.hero}>
          <AppIcon name="music" size={40} />
          <IText style={styles.heroTitle}>صوت ونس، مش صوت أي برنامج تاني</IText>
          <IText style={styles.heroSub}>
            عيلة أصوات واحدة مخصوصة للتطبيق: نقرة دافية على كل زرار، ونغمات قصيرة للإرسال والوصول والشير
            والتحديث. كل صوت بيتولّد جوه ونس، ومفيش أي صوت متاخد من مكتبة.
          </IText>
        </View>

        <View style={styles.row}>
          <IText style={styles.rowLabel}>أصوات الواجهة</IText>
          <Switch
            value={enabled}
            onValueChange={toggleEnabled}
            trackColor={{ true: colors.gold, false: colors.border }}
            thumbColor={enabled ? colors.ink : colors.text}
          />
        </View>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <IText style={styles.rowLabel}>وضع الهدوء (يسكت كل الأصوات)</IText>
            <IText style={styles.rowHint}>نفس مفتاح وضع الهدوء اللي بيكتم أصوات التفاعلات</IText>
          </View>
          <Switch
            value={quiet}
            onValueChange={toggleQuiet}
            trackColor={{ true: colors.gold, false: colors.border }}
            thumbColor={quiet ? colors.ink : colors.text}
          />
        </View>

        {GROUPS.map((group) => (
          <View key={group.title} style={styles.group}>
            <IText style={styles.groupTitle}>{group.title}</IText>
            {group.items.map((item) => (
              <Pressable
                key={item.name}
                style={styles.soundRow}
                onPress={() => playUiSound(item.name, { force: true })}
              >
                <AppIcon name="speaker" size={26} />
                <View style={{ flex: 1 }}>
                  <IText style={styles.soundLabel}>{item.label}</IText>
                  <IText style={styles.soundHint}>{item.hint}</IText>
                </View>
                <IText style={styles.soundFile}>{item.name}.wav</IText>
              </Pressable>
            ))}
          </View>
        ))}

        <IText style={styles.note}>
          الأصوات بتشتغل في التطبيق على أندرويد وiOS. لو حابب تسكتها كلها مرة واحدة استخدم «وضع الهدوء».
          الإشعارات برة التطبيق ليها صوت النظام العادي.
        </IText>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_900Black", fontWeight: "900" },
    hero: { backgroundColor: colors.surface, borderRadius: 20, padding: 18, gap: 6, alignItems: "flex-end", borderWidth: 1, borderColor: colors.border },
    heroTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    heroSub: { color: colors.muted, fontSize: 12, textAlign: "right", lineHeight: 19 },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, padding: 15, borderWidth: 1, borderColor: colors.border },
    rowLabel: { color: colors.text, fontSize: 13.5, flex: 1, textAlign: "right" },
    rowHint: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 3 },
    group: { backgroundColor: colors.surface, borderRadius: 20, padding: 12, gap: 6, borderWidth: 1, borderColor: colors.border },
    groupTitle: { color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", marginBottom: 2 },
    soundRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingVertical: 9, paddingHorizontal: 6, borderRadius: 12 },
    soundLabel: { color: colors.text, fontSize: 13.5, textAlign: "right" },
    soundHint: { color: colors.muted, fontSize: 10.5, textAlign: "right", marginTop: 2 },
    soundFile: { color: colors.muted, fontSize: 9.5 },
    note: { color: colors.muted, fontSize: 10.5, textAlign: "right", lineHeight: 17, paddingHorizontal: 4 },
  }),
);
