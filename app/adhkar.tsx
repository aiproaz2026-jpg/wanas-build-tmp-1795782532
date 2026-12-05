import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TextInput } from "react-native";
import { RefreshControl } from "@/components/sound-refresh-control";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { ADHKAR as ADHKAR_BASE, type AdhkarChapter } from "@/lib/adhkar-data";
import { QURAN_DUAS } from "@/lib/quran-duas-data";
import { HADITH_BOOK_CHAPTERS } from "@/lib/hadith-books";
import { ADHKAR_EXTRA } from "@/lib/adhkar-extra";
import { RUQYA_CHAPTER } from "@/lib/ruqya-data";
import { ISM_CHAPTER } from "@/lib/ism-data";
import { QURAN_DUAS_ALL, SURAH_NAMES } from "@/lib/deen-corpus";

const SURAH: Record<number, string> = { 2: "البقرة", 3: "آل عمران", 5: "المائدة", 7: "الأعراف", 10: "يونس", 11: "هود", 12: "يوسف", 14: "إبراهيم", 17: "الإسراء", 18: "الكهف", 20: "طه", 21: "الأنبياء", 23: "المؤمنون", 25: "الفرقان", 26: "الشعراء", 27: "النمل", 28: "القصص", 37: "الصافات", 38: "ص", 43: "الزخرف", 46: "الأحقاف", 59: "الحشر", 60: "الممتحنة", 66: "التحريم" };
/** أدعية الأنبياء والصالحين من القرآن — النص من المصحف كما هو، والمرجع سورة وآية. */
const QURAN_CHAPTER: AdhkarChapter = {
  id: 9001,
  title: "أدعية الأنبياء والصالحين من القرآن الكريم",
  items: QURAN_DUAS_ALL.map((d) => ({ text: d.text.replace(/([\u064B-\u0652\u08F0-\u08F2]) ا/g, "$1ا"), count: 1, /* i18n-ignore */ ref: `سورة ${SURAH_NAMES[d.surah] ?? d.surah}: ${d.from === d.to ? d.from : `${d.from}-${d.to}`}` })),
};
const ADHKAR: AdhkarChapter[] = [RUQYA_CHAPTER, ISM_CHAPTER, ...ADHKAR_BASE, ...ADHKAR_EXTRA, QURAN_CHAPTER, ...HADITH_BOOK_CHAPTERS];

const K = "wanas.adhkar.counts.v1";
/** يشيل التشكيل والعلامات القرآنية ويوحّد الألف/الياء/التاء المربوطة عشان البحث يلاقي النص المشكّل. */
const norm = (x: string) => x.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08F0-\u08FF\u200F]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
type Counts = Record<string, number>;

/** الأذكار — حصن المسلم كامل: ١٣٢ باب، لكل ذكر عدّاده ومرجعه. العدّ محفوظ على الجهاز. */
export default function AdhkarScreen() {
  useThemeContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ sec?: string; q?: string }>();
  const secParam = params.sec === "quran" ? "quran" : params.sec === "hadith" ? "hadith" : params.sec === "ruqya" ? "ruqya" : params.sec === "ism" ? "ism" : "all";
  // القسم المختار من الشرائح — بيبدأ من باراميتر الرابط وبيتغير بالدوس من غير تنقّل
  const [sec, setSec] = useState<"all" | "quran" | "hadith" | "ruqya" | "ism">(secParam);
  useEffect(() => { setSec(secParam); }, [secParam]);
  const chapters = sec === "quran" ? [QURAN_CHAPTER] : sec === "hadith" ? HADITH_BOOK_CHAPTERS : sec === "ruqya" ? [RUQYA_CHAPTER] : sec === "ism" ? [ISM_CHAPTER] : ADHKAR;
  const headTitle = sec === "quran" ? "أدعية الأنبياء من القرآن" : sec === "hadith" ? "أدعية من السنة النبوية" : sec === "ruqya" ? "الرقية الشرعية" : sec === "ism" ? "أحاديث اسم الله الأعظم" : "الأذكار";
  const [q, setQ] = useState(typeof params.q === "string" ? params.q : "");
  const [open, setOpen] = useState<AdhkarChapter | null>(null);
  const [counts, setCounts] = useState<Counts>({});
  const [idx, setIdx] = useState(false);
  const [idxQ, setIdxQ] = useState("");
  const [exp, setExp] = useState<Record<number, boolean>>({});
  // سحب للتحديث بنفس مكوّن الرئيسية (وصوته): بيعيد قراءة العدّادات المحفوظة
  const [refreshing, setRefreshing] = useState(false);
  async function reloadCounts() {
    try {
      const r = await AsyncStorage.getItem(K);
      if (r) setCounts(JSON.parse(r) as Counts);
    } catch { /* تجاهل */ }
  }
  async function onPullRefresh() {
    setRefreshing(true);
    try { await reloadCounts(); } finally { setRefreshing(false); }
  }
  useEffect(() => {
    void AsyncStorage.getItem(K).then((r) => { if (r) { try { setCounts(JSON.parse(r) as Counts); } catch { /* تجاهل */ } } });
  }, []);
  const bump = (key: string) => {
    setCounts((cur) => {
      const now = (cur[key] ?? 0) + 1; // العدّاد بيكمل فوق الهدف — التصفير بزر التصفير بس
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
    if (!s) return chapters;
    return chapters.filter((c) => norm(c.title).includes(s) || c.items.some((i) => norm(i.text).includes(s) || norm(i.ref).includes(s)));
  }, [q, chapters]);

  const idxList = useMemo(() => {
    const s2 = norm(idxQ.trim());
    if (!s2) return chapters;
    return chapters.map((c) => {
      const titleHit = norm(c.title).includes(s2);
      const hits = c.items.map((it, i) => ({ it, i })).filter((x) => norm(x.it.text).includes(s2) || norm(x.it.ref).includes(s2));
      return { c, titleHit, hits };
    }).filter((x) => x.titleHit || x.hits.length > 0);
  }, [idxQ, chapters]);

  if (idx) {
    return (
      <ScreenShell>
        <View style={s.topBar}>
          <Pressable onPress={() => setIdx(false)} hitSlop={12} accessibilityLabel="رجوع">
            <Ionicons name="arrow-forward" size={24} color={colors.text} />
          </Pressable>
          <Text style={s.topTitle} numberOfLines={1}>الفهرس</Text>
          <Text style={s.topMeta}>{chapters.length} باب</Text>
        </View>
        <View style={s.searchWrap}>
          <Ionicons name="search" size={17} color={colors.muted} />
          <TextInput
            value={idxQ}
            onChangeText={setIdxQ}
            placeholder="دوّر في الفهرس… باب أو ذكر"
            placeholderTextColor={colors.muted}
            style={s.search}
            returnKeyType="search"
          />
          {!!idxQ && (
            <Pressable onPress={() => setIdxQ("")} hitSlop={10} accessibilityLabel="امسح البحث">
              <Ionicons name="close-circle" size={18} color={colors.muted} />
            </Pressable>
          )}
        </View>
        <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onPullRefresh()} tintColor={colors.goldText} />}>
          {idxList.length === 0 && <Text style={s.empty}>مفيش باب أو ذكر بالكلمة دي.</Text>}
          {idxList.map((row) => {
            const c = (row as AdhkarChapter & { c?: AdhkarChapter }).c ?? (row as AdhkarChapter);
            const hits = (row as { hits?: { it: { text: string; ref: string }; i: number }[] }).hits ?? [];
            const isOpen = !!exp[c.id] || (!!idxQ && hits.length > 0);
            const items = idxQ && hits.length > 0 ? hits : c.items.map((it, i) => ({ it, i }));
            return (
              <View key={c.id} style={s.idxCard}>
                <Pressable style={s.idxHead} onPress={() => setExp((e) => ({ ...e, [c.id]: !isOpen }))} accessibilityLabel={`باب ${c.title}`}>
                  <View style={s.idxNum}><Text style={s.idxNumTx}>{chapters.findIndex((x) => x.id === c.id) + 1}</Text></View>
                  <Text style={s.idxTitle} numberOfLines={2}>{c.title}</Text>
                  <Text style={s.rowMeta}>{c.items.length}</Text>
                  <Ionicons name={isOpen ? "chevron-up" : "chevron-down"} size={16} color={colors.muted} />
                </Pressable>
                {isOpen && items.map(({ it, i }) => (
                  <Pressable
                    key={`${c.id}:${i}`}
                    style={s.idxItem}
                    onPress={() => { setOpen(c); setIdx(false); }}
                    accessibilityLabel={`${c.title} — الذكر ${i + 1}`}
                  >
                    <Text style={s.idxOrder}>{i + 1}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={s.idxItemTx} numberOfLines={2}>{it.text}</Text>
                      {!!it.ref && <Text style={s.idxRef} numberOfLines={1}>{it.ref}</Text>}
                    </View>
                  </Pressable>
                ))}
              </View>
            );
          })}
        </ScrollView>
      </ScreenShell>
    );
  }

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
        <ScrollView contentContainerStyle={s.wrap} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onPullRefresh()} tintColor={colors.goldText} />}>
          {open.items.map((it, i) => {
            const key = `${open.id}:${i}`;
            const done = (counts[key] ?? 0) >= it.count;
            return (
              <Pressable
                key={key}
                onPress={() => bump(key)}
                onLongPress={() => reset(key)}
                style={[s.item, done && s.itemDone]}
                accessibilityLabel={`${it.text.slice(0, 40)} (${counts[key] ?? 0}/${it.count})`}
              >
                <View style={s.itemTop}>
                  <Text style={s.itemOrder}>{i + 1}</Text>
                  <Text style={[s.itemText, { flex: 1 }]}>{it.text}</Text>
                </View>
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
      <Header title={headTitle} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.secRow}>
        {([
          ["all", "الكل"],
          ["quran", "القرآن"],
          ["hadith", "السنة"],
          ["ruqya", "الرقية"],
          ["ism", "اسم الله"],
        ] as const).map(([k, lbl]) => (
          <Pressable
            key={k}
            onPress={() => setSec(k)}
            style={[s.secChip, sec === k && s.secChipOn]}
            accessibilityRole="button"
            accessibilityLabel={`قسم ${lbl}`}
          >
            <Text style={[s.secChipTx, sec === k && s.secChipTxOn]}>{lbl}</Text>
          </Pressable>
        ))}
      </ScrollView>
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
      {!!q.trim() && (
        <Text style={s.hint}>{`${list.length} باب · ${list.reduce((n, c) => n + c.items.filter((i) => norm(i.text).includes(norm(q.trim())) || norm(i.ref).includes(norm(q.trim())) || norm(c.title).includes(norm(q.trim()))).length, 0)} ذكر فيه «${q.trim()}»` /* i18n-ignore */}</Text>
      )}
      <Pressable onPress={() => setIdx(true)} style={s.idxBtn} accessibilityRole="button" accessibilityLabel="فهرس الأذكار والأدعية">
        <Ionicons name="list-outline" size={17} color={colors.goldText} />
        <Text style={s.tasbeehTx}>الفهرس · كل الأبواب بالأرقام</Text>
        <Ionicons name="chevron-back" size={16} color={colors.muted} />
      </Pressable>
      <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
        {list.length === 0 && <Text style={s.empty}>مفيش ذكر بالكلمة دي.</Text>}
        {list.map((c) => {
          const total = c.items.length;
          const doneCount = c.items.filter((it, i) => (counts[`${c.id}:${i}`] ?? 0) >= it.count).length;
          return (
            <Pressable key={c.id} style={s.row} onPress={() => setOpen(c)} accessibilityLabel={`افتح باب ${c.title}`}>
              <View style={s.rowIcon}><Ionicons name="book-outline" size={18} color={colors.goldText} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle} numberOfLines={2}>{c.title}</Text>
                <Text style={s.rowMeta}>{total} {c.id === 9101 ? "حديث" : "ذكر"}{doneCount ? ` · خلّصت ${doneCount}` : ""}</Text>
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
  idxBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 8, paddingHorizontal: 14, minHeight: 44, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  idxCard: { borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  idxHead: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 12 },
  idxNum: { minWidth: 26, height: 26, borderRadius: 13, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  idxNumTx: { color: colors.background, fontSize: 12, fontFamily: "Cairo_700Bold" },
  idxTitle: { flex: 1, color: colors.text, fontSize: 14.5, fontFamily: "Cairo_700Bold", textAlign: "right" },
  idxItem: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 0.5, borderTopColor: colors.border },
  idxOrder: { minWidth: 22, color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold", textAlign: "center" },
  idxItemTx: { color: colors.text, fontSize: 13.5, lineHeight: 22, textAlign: "right" },
  idxRef: { color: colors.muted, fontSize: 11, marginTop: 4, textAlign: "right" },
  itemTop: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 8 },
  itemOrder: { minWidth: 20, color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold", textAlign: "center", marginTop: 4 },
  topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  topTitle: { flex: 1, color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", textAlign: "right" },
  topMeta: { color: colors.muted, fontSize: 12 },
  tasbeehRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 10, paddingHorizontal: 14, minHeight: 44, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.gold },
  secRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 10 },
  secChip: { paddingHorizontal: 14, minHeight: 36, justifyContent: "center", borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  secChipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  secChipTx: { color: colors.text, fontSize: 12.5 },
  secChipTxOn: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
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
