import React, { useState } from "react";
import { IText } from "@/components/app-icon";
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { KeyboardAvoid } from "@/components/keyboard-avoid";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

const TONES = [
  { key: "funny", label: "هزار", ask: "خفيفة ومرحة وفيها هزار مصري" },
  { key: "chill", label: "رايق", ask: "هادية ورايقة" },
  { key: "feels", label: "مشاعر", ask: "عاطفية وصادقة" },
  { key: "formal", label: "رسمي", ask: "مهذبة ومحترمة" },
  { key: "short", label: "قصير", ask: "قصيرة جدًا (جملة واحدة)" },
] as const;

/** كاتب الكابشن: Gemini عن طريق ai-chat، بالعامية المصرية، 3 اقتراحات قصيرة بنبرة تختارها. */
export function AiCaptionModal({ visible, seed, onClose, onPick }: { visible: boolean; seed: string; onClose: () => void; onPick: (t: string) => void }) {
  const insets = useSafeAreaInsets();
  const [tone, setTone] = useState<(typeof TONES)[number]["key"]>("chill");
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [opts, setOpts] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);

  async function go() {
    const about = (topic || seed).trim();
    if (!about) { setErr("اكتب فكرة أو كلمتين عن المنشور الأول."); return; }
    setBusy(true); setErr(null); setOpts([]);
    const t = TONES.find((x) => x.key === tone)!;
    const prompt = `اكتب 3 كابشنز قصيرة لمنشور على تطبيق اجتماعي، بالعامية المصرية، نبرتها ${t.ask}. كل كابشن في سطر لوحده، من غير ترقيم ولا شرح ولا علامات تنصيص، وبحد أقصى 140 حرف لكل واحد. موضوع المنشور: ${about.slice(0, 500)}`;
    try {
      const { data, error } = await supabase.functions.invoke("ai-chat", { body: { messages: [{ role: "user", content: prompt }] } });
      if (error) throw error;
      const reply = (data as { reply?: string })?.reply;
      if (!reply) throw new Error("no reply");
      const lines = reply.split("\n").map((l) => l.replace(/^[\s\-*•\d.)]+/, "").replace(/^["«]|["»]$/g, "").trim()).filter(Boolean).slice(0, 3);
      setOpts(lines);
    } catch {
      setErr("الكاتب مش متاح دلوقتي. جرّب بعد شوية.");
    } finally { setBusy(false); }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <Pressable style={styles.back} onPress={onClose}>
          <Pressable style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom + 8) }]} onPress={() => undefined}>
          <Text style={styles.title}>اكتبلي كابشن</Text>
          <TextInput style={styles.input} value={topic} onChangeText={setTopic} placeholder={seed ? "هنستخدم كلام المنشور، أو اكتب فكرة تانية" : "المنشور عن إيه؟"} placeholderTextColor={colors.muted} multiline textAlign="right" />
          <View style={styles.tones}>
            {TONES.map((x) => (
              <Pressable key={x.key} onPress={() => setTone(x.key)} style={[styles.chip, tone === x.key && styles.chipOn]}>
                <Text style={[styles.chipText, tone === x.key && { color: colors.ink }]}>{x.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={styles.go} onPress={() => void go()} disabled={busy}>
            {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.goText}>{opts.length ? "غيّرهم" : "اكتبلي"}</Text>}
          </Pressable>
          {err ? <Text style={styles.err}>{err}</Text> : null}
          <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: 8 }}>
            {opts.map((o, i) => (
              <Pressable key={i} style={styles.opt} onPress={() => { onPick(o); onClose(); }}>
                <Text style={styles.optText}>{o}</Text>
              </Pressable>
            ))}
          </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoid>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    back: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, gap: 12 },
    title: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 17, textAlign: "right" },
    input: { color: colors.text, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, minHeight: 56, fontFamily: "Cairo_600SemiBold" },
    tones: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    chip: { borderRadius: 999, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 7 },
    chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
    chipText: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 13 },
    go: { backgroundColor: colors.gold, borderRadius: 999, paddingVertical: 11, alignItems: "center" },
    goText: { color: colors.ink, fontFamily: "Cairo_700Bold" },
    err: { color: colors.red, textAlign: "right", fontFamily: "Cairo_600SemiBold" },
    opt: { backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12 },
    optText: { color: colors.text, textAlign: "right", lineHeight: 24, fontFamily: "Cairo_600SemiBold" },
  }),
);
