import React, { useCallback, useEffect, useState } from "react";
import { View, Text, TextInput, StyleSheet, ActivityIndicator } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

/** لو الحساب مفعّل عليه التحقق بخطوتين والجلسة لسه aal1 → نطلب كود التطبيق قبل عرض أي شاشة. */
export function MfaGate({ children }: { children: React.ReactNode }) {
  const [need, setNeed] = useState(false);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const check = useCallback(async () => {
    try {
      const { data: s } = await supabase.auth.getSession();
      if (!s.session) { setNeed(false); return; }
      const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (data && data.nextLevel === "aal2" && data.currentLevel !== "aal2") {
        const f = await supabase.auth.mfa.listFactors();
        const id = f.data?.totp?.find((x) => x.status === "verified")?.id ?? null;
        setFactorId(id); setNeed(!!id);
      } else setNeed(false);
    } catch { setNeed(false); }
  }, []);

  useEffect(() => {
    void check();
    const { data } = supabase.auth.onAuthStateChange(() => { void check(); });
    return () => data.subscription.unsubscribe();
  }, [check]);

  async function submit() {
    if (!factorId || code.length !== 6) return;
    setBusy(true); setErr(null);
    const ch = await supabase.auth.mfa.challenge({ factorId });
    if (ch.error) { setBusy(false); setErr(ch.error.message); return; }
    const v = await supabase.auth.mfa.verify({ factorId, challengeId: ch.data.id, code });
    setBusy(false);
    if (v.error) { setErr("الكود غلط، جرّب تاني."); return; }
    setCode(""); setNeed(false);
  }

  if (!need) return <>{children}</>;
  return (
    <View style={s.wrap}>
      <Text style={s.title}>التحقق بخطوتين</Text>
      <Text style={s.sub}>اكتب الكود المكوّن من 6 أرقام من تطبيق المصادقة.</Text>
      <TextInput value={code} onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" maxLength={6} style={s.input} placeholder="000000" placeholderTextColor={colors.muted} />
      {!!err && <Text style={s.err}>{err}</Text>}
      <Pressable style={[s.btn, (busy || code.length !== 6) && { opacity: 0.5 }]} disabled={busy || code.length !== 6} onPress={submit}>
        {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={s.btnTx}>تأكيد</Text>}
      </Pressable>
      <Pressable onPress={() => supabase.auth.signOut()}><Text style={s.out}>تسجيل الخروج</Text></Pressable>
    </View>
  );
}

const s = themedStyles(() => StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.background, justifyContent: "center", padding: 24, gap: 14 },
  title: { color: colors.text, fontSize: 24, fontFamily: "Cairo_900Black", textAlign: "right" },
  sub: { color: colors.muted, fontSize: 14, textAlign: "right" },
  input: { backgroundColor: colors.surface2, borderRadius: 16, padding: 16, color: colors.text, borderWidth: 1, borderColor: colors.border, textAlign: "center", fontSize: 22, letterSpacing: 8 },
  btn: { backgroundColor: colors.gold, minHeight: 54, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  btnTx: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 15 },
  err: { color: colors.red, textAlign: "right" },
  out: { color: colors.muted, textAlign: "center", marginTop: 6 },
}));
