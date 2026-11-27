import React, { useCallback, useEffect, useState } from "react";
import { IText } from "@/components/app-icon";
import { View, Text, StyleSheet, TextInput, ActivityIndicator, Alert, ScrollView, Image } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

/** التحقق بخطوتين (TOTP) عبر Supabase MFA. لازم يتفعّل MFA/TOTP من لوحة Supabase → Auth → Multi-Factor. */
export default function TwoFactorScreen() {
  useThemeContext();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.auth.mfa.listFactors();
    const f = data?.totp?.find((x) => x.status === "verified");
    setFactorId(f?.id ?? null);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function start() {
    setBusy(true); setErr(null);
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "WANAS " + Date.now() });
    setBusy(false);
    if (error || !data) { setErr(error?.message ?? "التحقق بخطوتين مش متفعّل من إعدادات Supabase."); return; }
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }
  async function confirm() {
    if (!enroll || code.length !== 6) return;
    setBusy(true); setErr(null);
    const ch = await supabase.auth.mfa.challenge({ factorId: enroll.id });
    if (ch.error) { setBusy(false); setErr(ch.error.message); return; }
    const v = await supabase.auth.mfa.verify({ factorId: enroll.id, challengeId: ch.data.id, code });
    setBusy(false);
    if (v.error) { setErr("الكود غلط، جرّب تاني."); return; }
    setEnroll(null); setCode(""); await load();
    Alert.alert("تمام", "التحقق بخطوتين اتفعّل على حسابك.");
  }
  function disable() {
    if (!factorId) return;
    Alert.alert("إيقاف التحقق بخطوتين؟", "حسابك هيبقى أقل أمانًا.", [
      { text: "إلغاء", style: "cancel" },
      { text: "إيقاف", style: "destructive", onPress: async () => {
        const { error } = await supabase.auth.mfa.unenroll({ factorId });
        if (error) Alert.alert("ماقدرناش", error.message); else await load();
      } },
    ]);
  }

  return (
    <ScreenShell>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Ionicons name="arrow-forward" size={24} color={colors.text} /></Pressable>
        <Text style={styles.title}>التحقق بخطوتين</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        {loading ? <ActivityIndicator color={colors.goldText} /> : enroll ? (
          <View style={styles.card}>
            <Text style={styles.h}>١) امسح الكود بتطبيق Google Authenticator</Text>
            <Image source={{ uri: enroll.qr }} style={{ width: 200, height: 200, alignSelf: "center", backgroundColor: "#fff" }} />
            <Text style={styles.sub}>أو أدخل المفتاح يدويًا:</Text>
            <Text selectable style={styles.secret}>{enroll.secret}</Text>
            <Text style={styles.h}>٢) اكتب الكود المكوّن من 6 أرقام</Text>
            <TextInput value={code} onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" maxLength={6} style={styles.input} placeholder="000000" placeholderTextColor={colors.muted} />
            <Pressable style={[styles.btn, (busy || code.length !== 6) && { opacity: 0.5 }]} disabled={busy || code.length !== 6} onPress={confirm}>
              <Text style={styles.btnTx}>تأكيد وتفعيل</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.card}>
            <IText style={styles.h}>{factorId ? "✅ التحقق بخطوتين مفعّل" : "حماية إضافية لحسابك"}</IText>
            <Text style={styles.sub}>{factorId ? "بنطلب كود من تطبيق المصادقة عند تسجيل الدخول." : "فعّله عشان محدش يدخل حسابك حتى لو عرف كلمة السر."}</Text>
            <Pressable style={[styles.btn, busy && { opacity: 0.5 }]} disabled={busy} onPress={factorId ? disable : start}>
              <Text style={styles.btnTx}>{factorId ? "إيقاف التحقق بخطوتين" : "تفعيل"}</Text>
            </Pressable>
          </View>
        )}
        {!!err && <Text style={styles.err}>{err}</Text>}
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_900Black" },
  card: { backgroundColor: colors.surface, borderRadius: 24, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.border },
  h: { color: colors.text, fontSize: 15, fontFamily: "Cairo_700Bold", textAlign: "right" },
  sub: { color: colors.muted, fontSize: 13, textAlign: "right", lineHeight: 21 },
  secret: { color: colors.goldText, fontSize: 14, textAlign: "center", letterSpacing: 2 },
  input: { backgroundColor: colors.surface2, borderRadius: 16, padding: 14, color: colors.text, borderWidth: 1, borderColor: colors.border, textAlign: "center", fontSize: 20, letterSpacing: 6 },
  btn: { backgroundColor: colors.gold, minHeight: 48, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  btnTx: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 15 },
  err: { color: colors.red, textAlign: "right", fontSize: 13 },
}));
