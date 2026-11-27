import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { loadMutedWords, saveMutedWords } from "@/lib/muted-words";

/** كلمات مكتومة: المنشورات اللي فيها الكلمات دي بتتخفي من الرئيسية عندك بس. */
export default function MutedWordsScreen() {
  useThemeContext();
  const [words, setWords] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  useEffect(() => { void loadMutedWords().then(setWords); }, []);
  async function add() {
    const w = draft.trim();
    if (!w) return;
    setWords(await saveMutedWords([...words, w]));
    setDraft("");
  }
  async function remove(w: string) { setWords(await saveMutedWords(words.filter((x) => x !== w))); }
  return (
    <ScreenShell>
      <Header title="كلمات مكتومة" />
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        <Text style={s.note}>أي منشور فيه الكلمات دي بيتخفي من الرئيسية عندك بس.</Text>
        <View style={s.addRow}>
          <Pressable style={s.addBtn} onPress={() => void add()} accessibilityLabel="أضف"><Ionicons name="add" size={22} color={colors.ink} /></Pressable>
          <TextInput style={s.input} value={draft} onChangeText={setDraft} onSubmitEditing={() => void add()} placeholder="اكتب كلمة تكتمها" placeholderTextColor={colors.muted} textAlign="right" maxLength={40} />
        </View>
        {words.length === 0 ? <Text style={s.note}>مفيش كلمات مكتومة.</Text> : words.map((w) => (
          <View key={w} style={s.row}>
            <Pressable onPress={() => void remove(w)} accessibilityLabel="شيل"><Ionicons name="close-circle" size={22} color={colors.muted} /></Pressable>
            <Text style={s.word}>{w}</Text>
          </View>
        ))}
      </ScrollView>
    </ScreenShell>
  );
}
const s = themedStyles(() => StyleSheet.create({
  body: { padding: 16, gap: 12 },
  note: { color: colors.muted, fontSize: 13, textAlign: "right", lineHeight: 20 },
  addRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  input: { flex: 1, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 14, color: colors.text, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15 },
  addBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  word: { color: colors.text, fontSize: 15 },
}));
