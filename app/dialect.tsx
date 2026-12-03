import React, { useCallback, useEffect, useState } from "react";
import { SectionTitle } from "@/components/premium-ui";
import { IText } from "@/components/app-icon";
import { View, Text, StyleSheet, ScrollView, TextInput, ActivityIndicator, Alert, Switch, Modal } from "react-native";
import { shareWanas } from "@/lib/share";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { getDialectPrefs, saveDialectPrefs } from "@/lib/excellence";
import { DIALECT_CODES, DIALECT_NAMES, LANG_OPTIONS, setAutoSuggest, getAutoSuggest, setTargetLang, translateDetailed } from "@/lib/translate";
import { UI_LANGS, useLang } from "@/lib/i18n";
import { LanguageList, type LangItem } from "@/components/language-list";

import { friendlyError } from "@/lib/error-text";
type DialectKey = string;
const DIALECT_ITEMS: LangItem[] = DIALECT_CODES.map((c) => ({ code: c, label: "عربي", native: DIALECT_NAMES[c] }));
const AUTO_ITEM: LangItem = { code: "auto", label: "اكتشاف تلقائي", native: "Auto" };
const labelOf = (c: string) => (c === "auto" ? "Auto" : DIALECT_NAMES[c] ?? UI_LANGS.find((l) => l.code === c)?.native ?? LANG_OPTIONS.find((l) => l.code === c)?.label ?? c);

const SAMPLES = [
  { label: "منشور فصحى", text: "أشعر اليوم بمزيج من الحماس والتعب، ولكنني ممتن لكل ما مررت به." },
  { label: "تعليق عامي", text: "والله أنا مبسوط قوي النهاردة وحاسس إن كل تعبي راح" },
  { label: "من إعلان", text: "نقدّم لكم تجربة فريدة تجمع بين الأصالة والحداثة في مكان واحد." },
];

/**
 * اللغات والترجمة — ترجمة النص بين الفصحى واللهجات العربية واللغات العالمية
 * عبر خدمة الخادم الآمنة، مع كشف تلقائي للغة المصدر واختيار لهجتك المفضلة.
 */
export default function DialectScreen() {
  useThemeContext();
  const [userId, setUserId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [target, setTarget] = useState<DialectKey>("masri");
  const [source, setSource] = useState<DialectKey | "auto">("auto");
  const [busy, setBusy] = useState(false);
  const [preferred, setPreferred] = useState<DialectKey>("masri");
  const [auto, setAuto] = useState(false);
  const [picker, setPicker] = useState<null | "from" | "to" | "pref">(null);
  const { lang } = useLang();

  const load = useCallback(async () => {
    void getAutoSuggest().then((v) => setAuto(v));
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id ?? null;
    setUserId(uid);
    if (!uid) return;
    try {
      const prefs = await getDialectPrefs(uid);
      setPreferred(prefs.preferred_dialect);
      const on = String(prefs.auto_translate) === "true"; // العمود نصي في القاعدة الحية
      setAuto(on);
      setAutoSuggest(on);
      setTargetLang(prefs.preferred_dialect);
      setTarget(prefs.preferred_dialect);
    } catch {
      // الإعدادات اختيارية — الشاشة تشتغل من غيرها
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await load();
    })();
    return () => {
      active = false;
    };
  }, [load]);

  const translate = async () => {
    if (!input.trim()) {
      Alert.alert("اكتب النص الأول", "الصق منشور أو تعليق وعايز تحوّله");
      return;
    }
    setBusy(true);
    try {
      const r = await translateDetailed(input, target, source === "auto" ? undefined : source);
      if (r.ok) setOutput(r.text);
      else Alert.alert("مش قادر أحوّل", "الترجمة مش متاحة دلوقتي. اتأكد من الإنترنت وجرّب تاني بعد شوية.");
    } catch (error) {
      Alert.alert("مش قادر أحوّل", friendlyError(error, "حاول تاني"));
    } finally {
      setBusy(false);
    }
  };

  const persist = async (dialect: DialectKey, autoTranslate: boolean) => {
    setPreferred(dialect);
    setAuto(autoTranslate);
    setTargetLang(dialect);
    setAutoSuggest(autoTranslate);
    if (!userId) return;
    try {
      await saveDialectPrefs(userId, dialect as never, autoTranslate);
    } catch (error) {
      Alert.alert("محصلش حفظ التفضيل", friendlyError(error, ""));
    }
  };

  return (
    <ScreenShell>
      <Header title="اللغات والترجمة" />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <IText style={styles.heroEmoji}>🌍</IText>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroTitle}>كلامك يفهمه الكل</Text>
            <Text style={styles.heroSub}>
              ترجم أي نص بين العربي (فصحى ولهجاته) والإنجليزي والفرنسي ولغات تانية — واله يكتشف اللغة لوحده.
            </Text>
          </View>
        </View>

        <Text style={styles.label}>ترجم من</Text>
        <Pressable style={styles.pickRow} onPress={() => setPicker("from")}>
          <Ionicons name="chevron-back" size={16} color={colors.muted} />
          <Text style={styles.pickText}>{labelOf(source)}</Text>
        </Pressable>
        <Text style={styles.label}>حوّل إلى</Text>
        <Pressable style={styles.pickRow} onPress={() => setPicker("to")}>
          <Ionicons name="chevron-back" size={16} color={colors.muted} />
          <Text style={styles.pickText}>{labelOf(target)}</Text>
        </Pressable>

        <View style={styles.inputBox}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="الصق النص هنا…"
            placeholderTextColor={colors.muted}
            style={styles.input}
            multiline
            textAlign="right"
            maxLength={1200}
          />
          <Text style={styles.counter}>{input.length}/1200</Text>
        </View>

        <View style={styles.samplesRow}>
          {SAMPLES.map((s) => (
            <Pressable key={s.label} style={styles.sampleChip} onPress={() => setInput(s.text)}>
              <Text style={styles.sampleText}>{s.label}</Text>
            </Pressable>
          ))}
        </View>

        <Pressable style={[styles.translateBtn, busy && { opacity: 0.6 }]} onPress={translate} disabled={busy}>
          {busy ? (
            <ActivityIndicator color={colors.ink} />
          ) : (
            <>
              <Ionicons name="swap-horizontal" size={18} color={colors.ink} />
              <Text style={styles.translateText}>حوّل لـ {labelOf(target)}</Text>
            </>
          )}
        </Pressable>

        {output ? (
          <View style={styles.resultBox}>
            <View style={styles.resultHeader}>
              <Text style={styles.resultLabel}>النتيجة ({labelOf(target)})</Text>
              <View style={styles.resultActions}>
                <Pressable onPress={() => Clipboard.setStringAsync(output)} hitSlop={8}>
                  <Ionicons name="copy-outline" size={18} color={colors.goldText} />
                </Pressable>
                <Pressable onPress={() => shareWanas({ message: output })} hitSlop={8}>
                  <Ionicons name="share-outline" size={18} color={colors.goldText} />
                </Pressable>
              </View>
            </View>
            <Text style={styles.resultText}>{output}</Text>
            <Pressable
              style={styles.swapBtn}
              onPress={() => {
                setInput(output);
                setOutput(input);
                setTarget(source === "auto" ? (preferred === target ? "fusha" : preferred) : source); setSource(target);
              }}
            >
              <Ionicons name="repeat" size={14} color={colors.text} />
              <Text style={styles.swapText}>اعكس الاتجاه</Text>
            </Pressable>
          </View>
        ) : null}

        <SectionTitle icon="gear" title="إعداداتك" />
        <View style={styles.card}>
          <Text style={styles.cardHint}>اللهجة/اللغة اللي تحب تقرا بيها أغلب المحتوى:</Text>
          <Pressable style={styles.pickRow} onPress={() => setPicker("pref")}>
            <Ionicons name="chevron-back" size={16} color={colors.muted} />
            <Text style={styles.pickText}>{labelOf(preferred)}</Text>
          </Pressable>
          <View style={styles.switchRow}>
            <Switch
              value={auto}
              onValueChange={(v) => persist(preferred, v)}
              trackColor={{ false: colors.surface3, true: colors.gold }}
              thumbColor={auto ? "#111" : "#eee"}
            />
            <Text style={styles.switchLabel}>اقترح الترجمة تلقائيًا على المنشورات اللي بلهجة مختلفة</Text>
          </View>
        </View>

        <Text style={styles.footer}>
          التحويل بيتم على خدمة ونس الآمنة (بدون مشاركة المفتاح على الجهاز)، وبيحافظ على الإيموجي والمنشن والهاشتاق
          زي ما هي.
        </Text>
      </ScrollView>
      <Modal visible={picker !== null} animationType="slide" onRequestClose={() => setPicker(null)}>
        <ScreenShell>
          <Header title={picker === "from" ? "ترجم من" : picker === "to" ? "حوّل إلى" : "اللغة"} action="تم" onAction={() => setPicker(null)} />
          <LanguageList
            items={UI_LANGS}
            uiLang={lang}
            extraTop={picker === "from" ? [AUTO_ITEM, ...DIALECT_ITEMS] : DIALECT_ITEMS}
            selected={picker === "from" ? source : picker === "to" ? target : preferred}
            onSelect={(c) => {
              if (picker === "from") setSource(c as DialectKey | "auto");
              else if (picker === "to") setTarget(c);
              else if (picker === "pref") void persist(c, auto);
              setPicker(null);
            }}
          />
        </ScreenShell>
      </Modal>
    </ScreenShell>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  body: { padding: 16, paddingBottom: 40, gap: 10 },
  hero: { flexDirection: "row-reverse", gap: 12, backgroundColor: colors.surface, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: colors.border },
  heroEmoji: { fontSize: 30 },
  heroTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  heroSub: { color: colors.muted, fontSize: 12.5, textAlign: "right", lineHeight: 19, marginTop: 4 },
  label: { color: colors.muted, fontSize: 11.5, textAlign: "right", marginTop: 4 },
  chipRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
  chip: { backgroundColor: colors.surface2, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.gold, borderColor: colors.goldText },
  chipText: { color: colors.text, fontSize: 12.5 },
  inputBox: { backgroundColor: colors.surface, borderRadius: 20, padding: 12, borderWidth: 1, borderColor: colors.border },
  input: { color: colors.text, fontSize: 14, minHeight: 120, textAlignVertical: "top", lineHeight: 22 },
  counter: { color: colors.muted, fontSize: 10, textAlign: "left" },
  samplesRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
  sampleChip: { backgroundColor: colors.surface2, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: colors.border },
  sampleText: { color: colors.muted, fontSize: 11 },
  translateBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.gold, borderRadius: 999, paddingVertical: 13 },
  pickRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  pickText: { color: colors.text, fontSize: 15, fontWeight: "600" },
  translateText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 14 },
  resultBox: { backgroundColor: "#F2C85B0F", borderRadius: 18, padding: 14, borderWidth: 1, borderColor: "#F2C85B55", gap: 8 },
  resultHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  resultLabel: { color: colors.goldText, fontSize: 11.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  resultActions: { flexDirection: "row-reverse", gap: 14 },
  resultText: { color: colors.text, fontSize: 14.5, lineHeight: 24, textAlign: "right" },
  swapBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 5, alignSelf: "flex-end" },
  swapText: { color: colors.muted, fontSize: 11.5 },
  sectionTitle: { color: colors.text, fontSize: 22, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", marginTop: 8 },
  card: { backgroundColor: colors.surface, borderRadius: 24, padding: 14, gap: 8, borderWidth: 1, borderColor: colors.border },
  cardHint: { color: colors.muted, fontSize: 12, textAlign: "right" },
  switchRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginTop: 4 },
  switchLabel: { color: colors.text, fontSize: 12, flex: 1, textAlign: "right", lineHeight: 18 },
  footer: { color: colors.muted, fontSize: 10.5, textAlign: "right", lineHeight: 17, marginTop: 8 },
})));
