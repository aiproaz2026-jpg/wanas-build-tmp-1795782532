import React, { useRef, useState } from "react";
import { View, Text, StyleSheet, TextInput, FlatList, ActivityIndicator, KeyboardAvoidingView, Platform } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Msg = { role: "user" | "assistant"; content: string };

/** مساعد ونس الذكي — بيمر على Edge Function «ai-chat» عشان المفتاح يفضل على السيرفر. */
export default function AiChat() {
  useThemeContext();
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<FlatList<Msg>>(null);

  async function send() {
    const t = text.trim();
    if (!t || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: t }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("ai-chat", { body: { messages: next } });
      if (error) throw error;
      const reply = (data as { reply?: string; error?: string })?.reply;
      setMsgs([...next, { role: "assistant", content: reply ?? (data as { error?: string })?.error ?? "مفيش رد" }]);
    } catch {
      setMsgs([...next, { role: "assistant", content: "المساعد مش متاح دلوقتي. جرّب بعد شوية." }]);
    } finally { setBusy(false); setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50); }
  }

  return (
    <ScreenShell>
      <View style={s.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Ionicons name="arrow-forward" size={24} color={colors.text} /></Pressable>
        <Text style={s.title}>مساعد ونس ✨</Text>
      </View>
      <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center", paddingHorizontal: 16, paddingBottom: 4 }}>المساعد مش خاص: كلامك بيتبعت لخدمة ذكاء اصطناعي خارجية، فمتكتبش فيه أسرار أو بيانات حساسة.</Text>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <FlatList ref={list} data={msgs} keyExtractor={(_, i) => String(i)} contentContainerStyle={{ padding: 16, gap: 10 }}
          ListEmptyComponent={<Text style={s.empty}>اسألني أي حاجة — أفكار منشورات، صياغة رسالة، أو أي سؤال.</Text>}
          renderItem={({ item }) => (
            <View style={[s.bub, item.role === "user" ? s.me : s.bot]}>
              <Text selectable style={[s.tx, item.role === "user" && { color: colors.ink }]}>{item.content}</Text>
            </View>
          )} />
        {busy && <ActivityIndicator color={colors.goldText} style={{ margin: 8 }} />}
        <View style={s.bar}>
          <TextInput value={text} onChangeText={setText} placeholder="اكتب رسالتك…" placeholderTextColor={colors.muted} style={s.input} multiline />
          <Pressable onPress={send} disabled={busy || !text.trim()} style={[s.send, (busy || !text.trim()) && { opacity: 0.5 }]}>
            <Ionicons name="send" size={20} color={colors.ink} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </ScreenShell>
  );
}

const s = themedStyles(() => StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_900Black" },
  empty: { color: colors.muted, textAlign: "center", marginTop: 40, lineHeight: 24 },
  bub: { maxWidth: "85%", borderRadius: 20, padding: 12 },
  me: { alignSelf: "flex-end", backgroundColor: colors.gold },
  bot: { alignSelf: "flex-start", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  tx: { color: colors.text, fontSize: 15, lineHeight: 24, textAlign: "right" },
  bar: { flexDirection: "row", gap: 8, padding: 12, alignItems: "flex-end" },
  input: { flex: 1, minHeight: 46, maxHeight: 120, backgroundColor: colors.surface2, borderRadius: 24, paddingHorizontal: 16, color: colors.text, textAlign: "right", borderWidth: 1, borderColor: colors.border },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
}));
