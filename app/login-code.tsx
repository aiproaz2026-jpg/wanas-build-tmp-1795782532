import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { BrandMark } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { authErrorMessage } from "@/lib/auth-errors";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { playUiSound } from "@/lib/ui-sounds";

/**
 * الدخول بكود على البريد — من غير كلمة مرور.
 *
 * بيبعت كود على بريدك، وتكتبه هنا، وتدخل. الكود بييجي من قالب الاستعادة
 * في Supabase (القالب اللي فيه {{ .Token }})، وده اللي بيخلي الكود يوصل كأرقام
 * مش لينك — قالب «الدخول بلينك» الافتراضي لسه من غير كود.
 *
 * لو الحساب معمول بجوجل وملهوش كلمة مرور، الطريق ده بيديك جلسة كاملة وتقدر بعدها
 * تحط كلمة مرور من «نسيت كلمة المرور».
 */
export default function LoginWithCodeScreen() {
  useThemeContext();
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<"info" | "error" | "success">("info");
  const [cooldown, setCooldown] = useState(0);
  const codeRef = useRef<TextInput | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function say(text: string, nextTone: "info" | "error" | "success" = "info") {
    setMessage(text);
    setTone(nextTone);
  }

  async function sendCode() {
    const normalized = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) {
      playUiSound("error");
      say("اكتب بريد إلكتروني صح الأول.", "error");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalized, {
        redirectTo: "wanas://auth-callback",
      });
      if (error) throw error;
      playUiSound("success");
      setEmail(normalized);
      setStep("code");
      setCooldown(60);
      say("بعتنالك كود على " + normalized + ". لو مش لاقيه، بص في «الرسائل غير المرغوب فيها».", "success");
      setTimeout(() => codeRef.current?.focus(), 400);
    } catch (error) {
      playUiSound("error");
      say(authErrorMessage(error, "ماقدرناش نبعت الكود دلوقتي. جرّب تاني بعد شوية."), "error");
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    const token = code.trim();
    if (token.length < 6 || token.length > 8) {
      playUiSound("error");
      say("اكتب الكود كامل (من 6 لـ 8 أرقام).", "error");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: "recovery" });
      if (error) throw error;
      if (!data.session) throw new Error("الكود اتقبل بس الجلسة مفتحتش؛ جرّب تدخل بكلمة المرور.");
      playUiSound("success");
      router.replace("/(tabs)");
    } catch (error) {
      playUiSound("error");
      say(authErrorMessage(error, "الكود مش مظبوط أو انتهت صلاحيته. اطلب كود جديد."), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.screen}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/auth"))} hitSlop={10} style={styles.backRow}>
            <Ionicons name="arrow-forward" size={24} color={colors.text} />
          </Pressable>
          <BrandMark />
          <Text style={styles.title}>الدخول بكود على البريد</Text>
          <Text style={styles.subtitle}>
            {step === "email"
              ? "اكتب بريدك وهنبعتلك كود. من غير كلمة مرور."
              : "اكتب الكود اللي وصلك على " + email}
          </Text>

          {step === "email" ? (
            <>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="البريد الإلكتروني"
                placeholderTextColor={colors.muted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="emailAddress"
                style={styles.input}
                editable={!busy}
              />
              <Pressable style={[styles.button, busy && styles.disabled]} onPress={sendCode} disabled={busy}>
                {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.buttonText}>ابعتلي كود</Text>}
              </Pressable>
            </>
          ) : (
            <>
              <TextInput
                ref={codeRef}
                value={code}
                onChangeText={(v) => setCode(v.replace(/[^0-9]/g, "").slice(0, 8))}
                placeholder="• • • • • •"
                placeholderTextColor={colors.muted}
                keyboardType="number-pad"
                maxLength={8}
                style={[styles.input, styles.codeInput]}
                editable={!busy}
              />
              <Pressable style={[styles.button, busy && styles.disabled]} onPress={verify} disabled={busy}>
                {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.buttonText}>دخول</Text>}
              </Pressable>
              <Pressable
                onPress={() => {
                  if (cooldown > 0) return;
                  void sendCode();
                }}
                disabled={busy || cooldown > 0}
              >
                <Text style={styles.link}>{cooldown > 0 ? `إعادة الإرسال بعد ${cooldown} ثانية` : "ماجاش الكود؟ ابعته تاني"}</Text>
              </Pressable>
              <Pressable onPress={() => setStep("email")} disabled={busy}>
                <Text style={styles.link}>غيّر البريد</Text>
              </Pressable>
            </>
          )}

          {message ? <Text accessibilityRole="alert" style={[styles.message, tone === "error" && { color: colors.red }, tone === "success" && { color: colors.green }]}>{message}</Text> : null}

          <Pressable onPress={() => router.replace("/auth")} disabled={busy}>
            <Text style={styles.switchText}>عندي كلمة مرور — دخول عادي</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1, padding: 24, justifyContent: "center", gap: 12 },
    backRow: { alignItems: "flex-end" },
    title: { color: colors.text, fontSize: 24, fontFamily: "Cairo_900Black", fontWeight: "900", textAlign: "right", marginTop: 14 },
    subtitle: { color: colors.muted, fontSize: 13.5, textAlign: "right", marginBottom: 10, lineHeight: 22 },
    input: { backgroundColor: colors.surface2, borderRadius: 16, padding: 16, color: colors.text, textAlign: "right", borderWidth: 1, borderColor: colors.border },
    codeInput: { textAlign: "center", fontSize: 26, letterSpacing: 10, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    button: { backgroundColor: colors.gold, minHeight: 54, borderRadius: 999, alignItems: "center", justifyContent: "center", marginTop: 6 },
    disabled: { opacity: 0.6 },
    buttonText: { color: colors.ink, fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    message: { color: colors.goldText, fontSize: 13, textAlign: "right", lineHeight: 21 },
    link: { color: colors.goldText, fontSize: 13, textAlign: "center", marginTop: 4 },
    switchText: { color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 10 },
  }),
);
