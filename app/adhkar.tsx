import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TextInput } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { ADHKAR as ADHKAR_BASE, type AdhkarChapter } from "@/lib/adhkar-data";
import { QURAN_DUAS } from "@/lib/quran-duas-data";
import { HADITH_BOOK_CHAPTERS } from "@/lib/hadith-books";

const SURAH: Record<number, string> = { 2: "البقرة", 3: "آل عمران", 5: "المائدة", 7: "الأعراف", 10: "يونس", 11: "هود", 12: "يوسف", 14: "إبراهيم", 17: "الإسراء", 18: "الكهف", 20: "طه", 21: "الأنبياء", 23: "المؤمنون", 25: "الفرقان", 26: "الشعراء", 27: "النمل", 28: "القصص", 37: "الصافات", 38: "ص", 43: "الزخرف", 46: "الأحقاف", 59: "الحشر", 60: "الممتحنة", 66: "التحريم" };
/** أدعية الأنبياء والصالحين من القرآن — النص من المصحف كما هو، والمرجع سورة وآية. */
const QURAN_CHAPTER: AdhkarChapter = {
  id: 9001,
  title: "أدعية الأنبياء والصالحين من القرآن الكريم",
  items: QURAN_DUAS.map((d) => ({ text: d.text.replace(/([\u064B-\u0652\u08F0-\u08F2]) ا/g, "$1ا"), count: 1, /* i18n-ignore */ ref: `سورة ${SURAH[d.surah] ?? d.surah}: ${d.from === d.to ? d.from : `${d.from}-${d.to}`}` })),
};
const ADHKAR: AdhkarChapter[] = [...ADHKAR_BASE, QURAN_CHAPTER, ...HADITH_BOOK_CHAPTERS];

const K = "wanas.adhkar.counts.v1";
/** يشيل التشكيل والعلامات القرآنية ويوحّد الألف/الياء/التاء المربوطة عشان البحث يلاقي النص المشكّل. */
const norm = (x: string) => x.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08F0-\u08FF\u200F]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
type Counts = Record<string, number>;

/** الأذكار — حصن المسلم كامل: ١٣٢ باب، لكل ذكر عدّاده ومرجعه. العدّ محفوظ على الجهاز. */
export default function AdhkarScreen() {
  useThemeContext();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<AdhkarChapter | null>(null);
  const [counts, setCounts] = useState<Counts>({});
  useEffect(() => {
    void AsyncStorage.getItem(K).then((r) => { if (r) { try { setCounts(JSON.parse(r) as Counts); } catch { /* تجاهل */ } } });
  }, []);
  const bump = (key: string, max: number) => {
    setCounts((cur) => {
      const now = Math.min(max, (cur[key] ?? 0) + 1);
      const next = { ...cur, [key]: now };
      void AsyncStorage.setItem(K, JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  };
  const reset = (key: string) => {
    setCounts((cur) => {
      const next = { ...cur };
      delete next[key];
      void AsyncStorage.setItem(K, JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  };
  const list = useMemo(() => {
    const s = norm(q.trim());
    if (!s) return ADHKAR;
    return ADHKAR.filter((c) => norm(c.title).includes(s) || c.items.some((i) => norm(i.text).includes(s)));
  }, [q]);

  if (open) {
    return (
      <ScreenShell>
        <View style={s.topBar}>
          <Pressable onPress={() => setOpen(null)} hitSlop={12} accessibilityLabel="رجوع">
            <Ionicons name="arrow-forward" size={24} color={colors.text} />
          </Pressable>
          <Text style={s.topTitle} numberOfLines={1}>{open.title}</Text>
          <Text style={s.topMeta}>{open.items.length}</Text>
        </View>
        <ScrollView contentContainerStyle={s.wrap}>
          {open.items.map((it, i) => {
            const key = `${open.id}:${i}`;
            const done = (counts[key] ?? 0) >= it.count;
            return (
              <Pressable
                key={key}
                onPress={() => bump(key, it.count)}
                onLongPress={() => reset(key)}
                style={[s.item, done && s.itemDone]}
                accessibilityLabel={`${it.text.slice(0, 40)} (${counts[key] ?? 0}/${it.count})`}
              >
                <Text style={s.itemText}>{it.text}</Text>
                <View style={s.itemRow}>
                  <View style={[s.counter, done && s.counterDone]}>
                    <Text style={[s.counterTx, done && s.counterTxDone]}>
                      {done ? "تم" : `${counts[key] ?? 0}/${it.count}`}
                    </Text>
                  </View>
                  {!!it.ref && <Text style={s.ref}>{it.ref}</Text>}
                </View>
              </Pressable>
            );
          })}
          <Text style={s.hint}>اضغط الذكر يعدّ، واضغط مطوّلًا تصفّر العداد.</Text>
        </ScrollView>
      </ScreenShell>
    );
  }

  return (
    <ScreenShell>
      <Header title="الأذكار" />
      <Pressable onPress={() => router.push("/tasbeeh" as never)} style={s.tasbeehRow} accessibilityRole="button" accessibilityLabel="عدّاد التسبيح">
        <Ionicons name="repeat" size={18} color={colors.goldText} />
        <Text style={s.tasbeehTx}>عدّاد التسبيح</Text>
        <Ionicons name="chevron-back" size={16} color={colors.muted} />
      </Pressable>
      <View style={s.searchWrap}>
        <Ionicons name="search" size={17} color={colors.muted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="ابحث في الأذكار"
          placeholderTextColor={colors.muted}
          style={s.search}
          returnKeyType="search"
        />
        {!!q && (
          <Pressable onPress={() => setQ("")} hitSlop={10} accessibilityLabel="امسح البحث">
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
        {list.length === 0 && <Text style={s.empty}>مفيش ذكر بالكلمة دي.</Text>}
        {list.map((c) => {
          const total = c.items.length;
          const doneCount = c.items.filter((it, i) => (counts[`${c.id}:${i}`] ?? 0) >= it.count).length;
          return (
            <Pressable key={c.id} style={s.row} onPress={() => setOpen(c)} accessibilityLabel={c.title}>
              <View style={s.rowIcon}><Ionicons name="book-outline" size={18} color={colors.goldText} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle} numberOfLines={2}>{c.title}</Text>
                <Text style={s.rowMeta}>{total} ذكر{doneCount ? ` · خلّصت ${doneCount}` : ""}</Text>
              </View>
              <Ionicons name="chevron-back" size={18} color={colors.muted} />
            </Pressable>
          );
        })}
      </ScrollView>
    </ScreenShell>
  );
}

const s = themedStyles(() => StyleSheet.create({
  topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  topTitle: { flex: 1, color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", textAlign: "right" },
  topMeta: { color: colors.muted, fontSize: 12 },
  tasbeehRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 10, paddingHorizontal: 14, minHeight: 44, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.gold },
  tasbeehTx: { flex: 1, color: colors.text, fontSize: 13.5, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  searchWrap: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 10, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
  search: { flex: 1, color: colors.text, fontSize: 14, textAlign: "right" },
  wrap: { padding: 16, gap: 10, paddingBottom: 40 },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  rowIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface2 },
  rowTitle: { color: colors.text, fontSize: 15, fontFamily: "Cairo_600SemiBold", textAlign: "right" },
  rowMeta: { color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 2 },
  item: { padding: 14, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 10 },
  itemDone: { borderColor: colors.goldText },
  itemText: { color: colors.text, fontSize: 15, lineHeight: 27, textAlign: "right" },
  itemRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 10 },
  counter: { minWidth: 58, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border, alignItems: "center" },
  counterDone: { backgroundColor: colors.gold, borderColor: colors.goldText },
  counterTx: { color: colors.text, fontSize: 12, fontFamily: "Cairo_700Bold" },
  counterTxDone: { color: colors.ink },
  ref: { flex: 1, color: colors.muted, fontSize: 11, textAlign: "left" },
  hint: { color: colors.muted, fontSize: 12, textAlign: "center", marginTop: 6 },
  empty: { color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 30 },
}));
