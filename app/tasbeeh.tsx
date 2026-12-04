import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, Pressable as RNPressable } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { Pressable } from "@/components/sound-pressable";
import { DrawnIcon } from "@/components/premium-ui";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { useChatTheme } from "@/lib/chat-themes";
import { playSfx } from "@/lib/sfx";
import { parseStored, resetKey, serialize, tapOnce } from "@/lib/tasbeeh-state";

/**
 * عدّاد التسبيح — عدّاد لمس، محفوظ على الجهاز، بصوت ونس واهتزاز خفيف،
 * وزر تصفير. الأذكار كلها لسه فيها عدّادها جوه شاشة الأذكار (مفيش حاجة اتشالت).
 */
type Dhikr = { key: string; text: string; target: number };
const PRESETS: Dhikr[] = [
  { key: "subhan", text: "سُبْحَانَ الله", target: 33 },
  { key: "hamd", text: "الْحَمْدُ لِلَّه", target: 33 },
  { key: "akbar", text: "اللهُ أَكْبَر", target: 34 },
  { key: "tahlil", text: "لَا إِلَهَ إِلَّا الله", target: 100 },
  { key: "istighfar", text: "أَسْتَغْفِرُ الله", target: 100 },
  { key: "salawat", text: "اللَّهُمَّ صَلِّ عَلَى مُحَمَّد", target: 100 },
];
const K = "wanas.tasbeeh.v1";

export default function TasbeehScreen() {
  useThemeContext();
  const { theme } = useChatTheme();
  const [idx, setIdx] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);

  const touched = useRef(false);
  useEffect(() => {
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(K);
        if (raw) {
          // لو المستخدم بدأ يعدّ قبل ما القراءة تخلص، منكتبش فوق عدّه
          if (touched.current) return;
          const parsed = parseStored(raw);
          setCounts(parsed.counts);
          setTotal(parsed.total);
        }
      } catch {
        /* يبدأ من صفر */
      }
    })();
  }, []);

  const persist = useCallback(async (next: Record<string, number>, nextTotal: number) => {
    try {
      await AsyncStorage.setItem(K, serialize({ counts: next, total: nextTotal }));
    } catch {
      /* العدّ شغال في الجلسة */
    }
  }, []);

  const dhikr = PRESETS[idx];
  const value = counts[dhikr.key] ?? 0;

  function tap() {
    touched.current = true;
    playSfx("tab");
    if (process.env.EXPO_OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    const st = tapOnce({ counts, total }, dhikr.key);
    setCounts(st.counts);
    setTotal(st.total);
    if (st.counts[dhikr.key] === dhikr.target) playSfx("done");
    void persist(st.counts, st.total);
  }

  function reset() {
    touched.current = true;
    playSfx("tab");
    const st = resetKey({ counts, total }, dhikr.key);
    setCounts(st.counts);
    void persist(st.counts, st.total);
  }

  const pct = Math.min(1, value / dhikr.target);
  const over = value > dhikr.target;
  return (
    <ScreenShell>
      <Header title="عدّاد التسبيح" />
      <View style={[styles.wrap, { backgroundColor: theme.bg }]}>
        <View style={styles.chips}>
          {PRESETS.map((p, i) => (
            <Pressable
              key={p.key}
              onPress={() => {
                if (i === idx) return;
                playSfx("tab");
                setIdx(i);
                // طلب المستخدم: أي تسبيح جديد يتدخّل عليه بيتصفّر لوحده من غير زرار
                const st = resetKey({ counts, total }, p.key);
                setCounts(st.counts);
                void persist(st.counts, st.total);
              }}
              style={[styles.chip, { backgroundColor: i === idx ? theme.accent : theme.surface2, borderColor: i === idx ? theme.accent : theme.border }]}
              accessibilityRole="button"
              accessibilityState={{ selected: i === idx }}
              accessibilityLabel={p.text}
            >
              <Text style={[styles.chipTx, { color: i === idx ? theme.accentText : theme.text }]} numberOfLines={1}>{p.text}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={[styles.dhikr, { color: theme.text }]}>{dhikr.text}</Text>

        <View style={[styles.counterCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <RNPressable
            onPress={tap}
            style={[styles.counter, { borderColor: theme.accent, backgroundColor: theme.surface2 }]}
            accessibilityRole="button"
            accessibilityLabel={`عدّاد ${dhikr.text}، ${value} من ${dhikr.target}`}
          >
            {/* العدد بيكمل عادي بعد الهدف: الـ33 سنة مرجعية بس، مش سقف. بعد الهدف الرقم بيتلوّن ذهبي */}
            <Text style={[styles.count, { color: over ? theme.accent : theme.text }]}>{value}</Text>
            <Text style={[styles.target, { color: theme.muted }]}>من {dhikr.target}</Text>
            {over && <Text style={[styles.overTx, { color: theme.accent }]}>كملت السنة</Text>}
            <View style={[styles.track, { backgroundColor: theme.surface2 }]}>
              <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: theme.accent }]} />
            </View>
          </RNPressable>
          {/* زر التصفير جوّه الكادر، تحت على اليمين */}
          <Pressable
            onPress={reset}
            style={[styles.resetBtn, { backgroundColor: theme.surface2, borderColor: theme.accent }]}
            accessibilityRole="button"
            accessibilityLabel="تصفير عدّاد الذكر ده"
          >
            <Ionicons name="refresh" size={17} color={theme.accent} />
            <Text style={[styles.resetTx, { color: theme.text }]}>تصفير</Text>
          </Pressable>
        </View>

        <View style={styles.actions}>
          <View style={[styles.action, { backgroundColor: theme.surface2, borderColor: theme.border }]}>
            <DrawnIcon name="stats-chart-outline" size={18} color={theme.accent} />
            <Text style={[styles.actionTx, { color: theme.text }]}>إجمالي اليوم {total}</Text>
          </View>
        </View>
        <Text style={[styles.note, { color: theme.muted }]}>العدّ محفوظ على جهازك. لو وصلت للعدد المستهدف بيطلع صوت تهنئة خفيف.</Text>
      </View>
    </ScreenShell>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  wrap: { flex: 1, padding: 16, gap: 14, alignItems: "center" },
  chips: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, justifyContent: "center" },
  chip: { paddingHorizontal: 12, minHeight: 36, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center", maxWidth: "48%" },
  chipTx: { fontSize: 12.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  dhikr: { fontSize: 24, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "center", marginTop: 8 },
  counterCard: { width: 286, borderRadius: 26, borderWidth: 1, alignItems: "center", paddingTop: 12, paddingBottom: 12, position: "relative" },
  resetBtn: { position: "absolute", bottom: 8, right: 8, flexDirection: "row-reverse", alignItems: "center", gap: 6, paddingHorizontal: 12, minHeight: 36, borderRadius: 12, borderWidth: 1.5 },
  resetTx: { fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  counter: { width: 236, height: 236, borderRadius: 118, borderWidth: 3, alignItems: "center", justifyContent: "center", gap: 6 },
  count: { fontSize: 64, fontFamily: "Cairo_900Black", fontWeight: "900" },
  target: { fontSize: 13 },
  overTx: { fontSize: 11.5, fontFamily: "Cairo_700Bold", fontWeight: "bold", marginTop: 2 },
  track: { width: 150, height: 6, borderRadius: 3, overflow: "hidden", marginTop: 6 },
  fill: { height: 6 },
  actions: { flexDirection: "row-reverse", gap: 10, marginTop: 4 },
  action: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 14, minHeight: 44, borderRadius: 14, borderWidth: 1 },
  actionTx: { fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  note: { fontSize: 11.5, textAlign: "center", lineHeight: 18, marginTop: 4, paddingHorizontal: 20 },
})));
