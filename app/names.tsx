import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, TextInput, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { NAMES_ALLAH, NAMES_ALLAH_SRC } from "@/lib/names-allah";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

const arNum = (n: number) => String(n).replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));
/** توحيد النص العربي للبحث: شيل التشكيل وتوحيد الهمزات والتاء المربوطة. */
function normAr(t: string): string {
  return t
    .replace(/[\u064B-\u0652\u0670\u06D6-\u06ED]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\u0640/g, "")
    .trim();
}

/** أسماء الله الحسنى — رواية ابن ماجه ٣٨٦١ (صحيح)، مع البحث والعدد. */
export default function NamesScreen() {
  useThemeContext();
  const router = useRouter();
  const [q, setQ] = useState("");
  const qn = normAr(q.trim());
  const list = useMemo(() => NAMES_ALLAH.filter((n) => !qn || normAr(n).includes(qn)), [qn]);
  return (
    <ScreenShell>
      <Header title="أسماء الله الحسنى" />
      <View style={s.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="رجوع">
          <Ionicons name="arrow-forward" size={22} color={colors.text} />
        </Pressable>
        <Text style={s.count}>{`${arNum(list.length)} من ${arNum(NAMES_ALLAH.length)}` /* i18n-ignore */}</Text>
      </View>
      <View style={s.searchWrap}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="دوّر في الأسماء…"
          placeholderTextColor={colors.muted}
          style={s.searchInput}
          accessibilityLabel="بحث في الأسماء"
        />
        {!!q && (
          <Pressable onPress={() => setQ("")} hitSlop={8} accessibilityLabel="مسح البحث">
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={s.wrap}>
        {list.length === 0 && <Text style={s.empty}>مفيش اسم بالكلمة دي.</Text>}
        {list.map((n) => {
          const idx = NAMES_ALLAH.indexOf(n) + 1;
          return (
            <View key={n} style={s.row}>
              <View style={s.num}><Text style={s.numTx}>{arNum(idx)}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.name}>{n}</Text>
                <Text style={s.ref}>{`${NAMES_ALLAH_SRC.book} — ${NAMES_ALLAH_SRC.grade}`}</Text>
              </View>
            </View>
          );
        })}
        <Text style={s.note}>{NAMES_ALLAH_SRC.note}</Text>
      </ScrollView>
    </ScreenShell>
  );
}

const s = themedStyles(() => StyleSheet.create({
  topBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 8 },
  count: { color: colors.muted, fontSize: 13 },
  searchWrap: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, minHeight: 44, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, textAlign: "right", paddingVertical: 8 },
  wrap: { padding: 16, gap: 8, paddingBottom: 40 },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12 },
  num: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  numTx: { color: colors.muted, fontSize: 12 },
  name: { color: colors.goldText, fontSize: 20, textAlign: "right", fontFamily: "Cairo_700Bold" },
  ref: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 2 },
  empty: { color: colors.muted, textAlign: "center", marginTop: 30 },
  note: { color: colors.muted, fontSize: 12, textAlign: "right", lineHeight: 20, marginTop: 12 },
}));
