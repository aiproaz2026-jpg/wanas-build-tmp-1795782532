import React, { useRef, useState } from "react";
import { IText } from "@/components/app-icon";
import { View, Text, StyleSheet, TextInput, FlatList, ActivityIndicator, KeyboardAvoidingView, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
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
  const [notice, setNotice] = useState<string | null>(null);
  const list = useRef<FlatList<Msg>>(null);
  React.useEffect(() => {
    void AsyncStorage.getItem("wanas:ai-chat").then((v) => { if (v) try { setMsgs(JSON.parse(v) as Msg[]); } catch { /* تاريخ تالف */ } }).catch(() => undefined);
  }, []);
  React.useEffect(() => { void AsyncStorage.setItem("wanas:ai-chat", JSON.stringify(msgs.slice(-40))).catch(() => undefined); }, [msgs]);

  async function send() {
    const t = text.trim();
    if (!t || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: t }];
    setMsgs(next); setText(""); setBusy(true); setNotice(null);
    try {
      const { data, error } = await supabase.functions.invoke("ai-chat", { body: { messages: next } });
      if (error) throw error;
      const reply = (data as { reply?: string })?.reply;
      if (!reply) throw new Error("empty");
      setMsgs([...next, { role: "assistant", content: reply }]);
    } catch (e) {
      // رسالة الخطأ بتظهر للمستخدم بس، ومش بتتحفظ في التاريخ (ما بتتبعتش للسيرفر)
      let m = "المساعد مش متاح دلوقتي. جرّب بعد شوية.";
      try {
        const ctx = (e as { context?: Response })?.context;
        const j = ctx && typeof ctx.json === "function" ? await ctx.json() : null;
        if (j?.error && typeof j.error === "string") m = j.error;
      } catch { /* نفضل على الرسالة العامة */ }
      setNotice(m);
    } finally { setBusy(false); setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50); }
  }

  return (
    <ScreenShell>
      <View style={s.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Ionicons name="arrow-forward" size={24} color={colors.text} /></Pressable>
        <Text style={s.title}>مساعدك في WANAS</Text>
      </View>
      <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center", paddingHorizontal: 16, paddingBottom: 4 }}>حافظ على أسرارك ولا ترسلها لي هنا حفاظًا عليك</Text>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <FlatList ref={list} data={msgs} keyExtractor={(_, i) => String(i)} contentContainerStyle={{ padding: 16, gap: 10 }}
          ListEmptyComponent={<Text style={s.empty}>اسألني أي حاجة — أفكار منشورات، صياغة رسالة، أو أي سؤال.</Text>}
          renderItem={({ item }) => (
            <View style={[s.bub, item.role === "user" ? s.me : s.bot]}>
              <Text selectable style={[s.tx, item.role === "user" && { color: colors.ink }]}>{item.content}</Text>
            </View>
          )} />
        {notice && <Text style={[s.empty, { marginTop: 0, paddingHorizontal: 16 }]}>{notice}</Text>}
        {busy && <ActivityIndicator color={colors.goldText} style={{ margin: 8 }} />}
        <View style={s.bar}>
          <TextInput value={text} onChangeText={setText} placeholder="اكتب رسالتك…" placeholderTextColor={colors.muted} style={s.input} multiline />
          <Pressable onPress={send} accessibilityRole="button" accessibilityLabel="إرسال" disabled={busy || !text.trim()} style={[s.send, (busy || !text.trim()) && { opacity: 0.5 }]}>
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
