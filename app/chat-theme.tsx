import React, { useState } from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { Pressable } from "@/components/sound-pressable";
import { DrawnIcon } from "@/components/premium-ui";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { CHAT_THEMES, CHAT_THEME_ORDER, type ChatThemeId } from "@/lib/chat-themes";
import { THEME_TABS, useGlobalTheme, useTabTheme, type ThemeTab } from "@/lib/theme-scope";
import { playSfx } from "@/lib/sfx";

/**
 * ثيمات الونسة — من هنا المستخدم بيحكم شكل التطبيق كله من مكان واحد:
 * ١) ثيم عام واحد بيسري على كل التبويبات (الرئيسية · فيديو · المجالس · الونسة · الملف · الشات).
 * ٢) لكل تبويب اختيار: «نفس ثيم التطبيق» أو ثيم مختلف لوحده (Override).
 * الاختيار بيتحفظ على الجهاز، والألوان بتتطبق فورًا على الشاشات اللي بتقرأ من ألوان التطبيق.
 */
function ThemeCard({ id, active, onPick }: { id: ChatThemeId; active: boolean; onPick: () => void }) {
  const t = CHAT_THEMES[id];
  return (
    <Pressable
      onPress={() => { playSfx("tab"); onPick(); }}
      style={[styles.card, { backgroundColor: t.bg, borderColor: active ? t.accent : t.border, borderWidth: active ? 2 : 1 }]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`ثيم ${t.name}`}
    >
      <View style={styles.head}>
        <View style={[styles.swatch, { backgroundColor: t.accent }]} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: t.text }]}>{t.name}</Text>
          <Text style={[styles.hint, { color: t.muted }]}>{t.hint}</Text>
        </View>
        {active ? <DrawnIcon name="checkmark-circle" size={22} color={t.accent} /> : <View style={{ width: 22 }} />}
      </View>
      <View style={styles.previewRow}>
        <View style={[styles.bubbleIn, { backgroundColor: t.bubbleIn, borderRadius: t.radius }]}>
          <Text style={[styles.bubbleTx, { color: t.bubbleInText }]}>إزيك يا صاحبي</Text>
        </View>
        <View style={[styles.bubbleOut, { backgroundColor: t.bubbleOut, borderRadius: t.radius }]}>
          <Text style={[styles.bubbleTx, { color: t.bubbleOutText }]}>الحمد لله تمام</Text>
        </View>
      </View>
      <View style={styles.previewList}>
        <View style={[styles.miniAvatar, { backgroundColor: t.accent }]} />
        <View style={{ flex: 1, gap: 5 }}>
          <View style={[styles.miniLine, { backgroundColor: t.text, width: "52%" }]} />
          <View style={[styles.miniLine, { backgroundColor: t.muted, width: "76%" }]} />
        </View>
        <View style={[styles.miniPill, { backgroundColor: t.accent }]} />
      </View>
    </Pressable>
  );
}

function TabOverrideRow({ tab }: { tab: { key: ThemeTab; label: string } }) {
  const [open, setOpen] = useState(false);
  const { theme, override, setTab } = useTabTheme(tab.key);
  const currentLabel = override === "global" ? "نفس ثيم التطبيق" : CHAT_THEMES[override].name;
  return (
    <View style={styles.overrideBox}>
      <Pressable style={styles.overrideRow} onPress={() => { playSfx("tab"); setOpen((v) => !v); }} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View style={[styles.dot, { backgroundColor: theme.accent }]} />
        <View style={{ flex: 1 }}>
          <Text style={styles.overrideTitle}>{tab.label}</Text>
          <Text style={styles.overrideSub}>{currentLabel}</Text>
        </View>
        <DrawnIcon name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </Pressable>
      {open && (
        <View style={styles.overrideList}>
          <Pressable
            style={[styles.opt, override === "global" && styles.optOn]}
            onPress={() => { playSfx("tab"); setTab("global"); setOpen(false); }}
            accessibilityRole="button"
            accessibilityState={{ selected: override === "global" }}
          >
            <Text style={styles.optText}>نفس ثيم التطبيق</Text>
            {override === "global" && <DrawnIcon name="checkmark" size={16} color={colors.goldText} />}
          </Pressable>
          {CHAT_THEME_ORDER.map((id) => {
            const th = CHAT_THEMES[id];
            const on = override === id;
            return (
              <Pressable
                key={id}
                style={[styles.opt, on && styles.optOn]}
                onPress={() => { playSfx("tab"); setTab(id); setOpen(false); }}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <View style={[styles.optSwatch, { backgroundColor: th.accent, borderColor: th.border }]} />
                <Text style={[styles.optText, { flex: 1 }]}>{th.name}</Text>
                {on && <DrawnIcon name="checkmark" size={16} color={colors.goldText} />}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

export default function ChatThemeScreen() {
  useThemeContext();
  const { themeId, setGlobal } = useGlobalTheme();
  return (
    <ScreenShell>
      <Header title="ثيم الونسة" />
      <ScrollView contentContainerStyle={styles.list}>
        <Text style={styles.sectionTitle}>ثيم التطبيق</Text>
        <Text style={styles.intro}>ثيم واحد بيسري على التطبيق كله من مكان واحد: الرئيسية · فيديو · المجالس · الونسة · الملف · الشات. بيتحفظ على جهازك.</Text>
        {CHAT_THEME_ORDER.map((id) => (
          <ThemeCard key={id} id={id} active={id === themeId} onPick={() => setGlobal(id)} />
        ))}

        <Text style={[styles.sectionTitle, { marginTop: 18 }]}>ثيم كل تبويب</Text>
        <Text style={styles.intro}>لو عايز تبويب واحد يختلف عن التطبيق كله، اختاره من هنا. الافتراضي «نفس ثيم التطبيق».</Text>
        {THEME_TABS.map((tab) => (
          <TabOverrideRow key={tab.key} tab={tab} />
        ))}

        <Text style={styles.foot}>الثيم الافتراضي «ونس الذهبي» هو تصميمك الأساسي. الباقي اختياري ومجاني بالكامل، ومفيش أي عنصر بيتشال من الشاشات مهما اتغير الثيم.</Text>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  list: { padding: 16, paddingBottom: 40, gap: 12 },
  sectionTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  intro: { color: colors.muted, fontSize: 12.5, lineHeight: 20, textAlign: "right" },
  card: { borderRadius: 20, padding: 14, gap: 10 },
  head: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  swatch: { width: 26, height: 26, borderRadius: 13 },
  name: { fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  hint: { fontSize: 11.5, marginTop: 2, textAlign: "right" },
  previewRow: { flexDirection: "row-reverse", justifyContent: "space-between", gap: 8 },
  bubbleIn: { paddingHorizontal: 12, paddingVertical: 8, maxWidth: "48%" },
  bubbleOut: { paddingHorizontal: 12, paddingVertical: 8, maxWidth: "48%" },
  bubbleTx: { fontSize: 12, fontFamily: "Cairo_600SemiBold" },
  previewList: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  miniAvatar: { width: 30, height: 30, borderRadius: 15 },
  miniLine: { height: 7, borderRadius: 4, opacity: 0.85 },
  miniPill: { width: 18, height: 18, borderRadius: 9 },
  foot: { color: colors.muted, fontSize: 11.5, lineHeight: 18, textAlign: "right", marginTop: 6 },
  overrideBox: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  overrideRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  overrideTitle: { color: colors.text, fontSize: 13.5, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  overrideSub: { color: colors.muted, fontSize: 11.5, marginTop: 2, textAlign: "right" },
  overrideList: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 4 },
  opt: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  optOn: { backgroundColor: colors.goldSoft },
  optSwatch: { width: 20, height: 20, borderRadius: 10, borderWidth: 1 },
  optText: { color: colors.text, fontSize: 13, fontFamily: "Cairo_600SemiBold", textAlign: "right" },
})));
