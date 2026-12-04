import React, { useState } from "react";
import { IText } from "@/components/app-icon";
import { DrawnIcon } from "@/components/premium-ui";
import { View, Text, StyleSheet, ScrollView, Alert, ActivityIndicator, TextInput } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { exportDms } from "@/lib/dm-gw";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { File, Paths } from "expo-file-system";
import { ScreenShell } from "@/components/wanas-ui";
import { SettingsSearch } from "@/components/settings-search";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { errorMessage } from "@/lib/errors";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

import { friendlyError } from "@/lib/error-text";
/**
 * حسابي وبياناتي — القسم 35.
 * تصدير حقيقي لبياناتك من الجداول اللي RLS بتسمحلك بيها، ومشاركة الملف.
 * حذف الحساب: بيتسجّل طلب حقيقي في `content_reports` بنوع طلب حذف
 * (التطبيق مش بيمسح auth.users لأنه محتاج Service Role مش موجود في التطبيق أبدًا)،
 * وبيوضّح للمستخدم إن الحساب بيتوقف فعليًا بعد المراجعة.
 */
const TABLES: { table: string; column: string; label: string }[] = [
  { table: "posts", column: "author_id", label: "منشوراتي" },
  { table: "comments", column: "author_id", label: "تعليقاتي" },
  { table: "post_reactions", column: "user_id", label: "تفاعلاتي" },
  { table: "saves", column: "user_id", label: "محفوظاتي" },
  { table: "stories", column: "user_id", label: "قصصي" },
  { table: "direct_messages", column: "sender_id", label: "رسائلي" },
  { table: "friends", column: "user_a", label: "أصدقائي" },
  { table: "blocks", column: "blocker_id", label: "حظري" },
];

export default function AccountScreen() {
  useThemeContext();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [handle, setHandle] = useState("");
  const [shownName, setShownName] = useState("");
  const [bio, setBio] = useState("");
  const [loadedProfile, setLoadedProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [origHandle, setOrigHandle] = useState("");
  const [handleState, setHandleState] = useState<"idle" | "checking" | "ok" | "taken" | "reserved" | "format">("idle");
  React.useEffect(() => {
    const h = handle.trim().replace(/^@/, "").toLowerCase();
    if (!loadedProfile || !h || h === origHandle.toLowerCase()) { setHandleState("idle"); return; }
    setHandleState("checking");
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc("username_check", { p_username: h });
      const r = data as { ok?: boolean; reason?: string } | null;
      setHandleState(!r ? "idle" : r.ok ? "ok" : r.reason === "taken" ? "taken" : r.reason === "reserved" ? "reserved" : "format");
    }, 450);
    return () => clearTimeout(t);
  }, [handle, origHandle, loadedProfile]);

  React.useEffect(() => {
    const t = setTimeout(async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return;
      const { data } = await supabase.from("profiles").select("username, display_name, bio").eq("id", uid).maybeSingle();
      setHandle(data?.username ?? "");
      setOrigHandle(data?.username ?? "");
      setShownName(data?.display_name ?? "");
      setBio(data?.bio ?? "");
      setLoadedProfile(true);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  /** تعديل اليوزر نيم @ والاسم والنبذة — بيتحفظ فعليًا في profiles. */
  async function saveProfile() {
    if (savingProfile) return;
    const cleanHandle = handle.trim().replace(/^@/, "");
    if (!/^[a-zA-Z0-9_.]{3,20}$/.test(cleanHandle)) {
      Alert.alert("اليوزر نيم غلط", "من 3 لـ20 حرف: إنجليزي وأرقام و _ و . بس (من غير @ ومن غير مسافات).");
      return;
    }
    if (handleState === "taken" || handleState === "reserved") {
      Alert.alert("اليوزر نيم مش متاح", handleState === "taken" ? "اليوزر نيم ده محجوز — جرّب واحد تاني." : "الاسم ده محجوز من ونس.");
      return;
    }
    setSavingProfile(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("محتاج تسجيل دخول");
      // نعدّل نفس صف الحساب (بالـ id) ونتأكد إن الصف اتغيّر فعلاً — مش بنعمل حساب جديد أبدًا
      const patch = { username: cleanHandle.toLowerCase(), display_name: shownName.trim() || cleanHandle, bio: bio.trim() || null };
      const { data: updated, error } = await supabase.from("profiles").update(patch).eq("id", uid).select("id, username");
      if (error) {
        if (error.code === "23505") throw new Error("اليوزر نيم ده محجوز — جرّب واحد تاني");
        const m = /username_rate_limited:(\d+)/.exec(error.message ?? "");
        if (m) throw new Error(`تقدر تغيّر اليوزر نيم مرة كل 14 يوم — فاضل ${m[1]} يوم.`);
        if (/username_taken/.test(error.message ?? "")) throw new Error("اليوزر نيم ده محجوز — جرّب واحد تاني");
        if (/username_(format|reserved)/.test(error.message ?? "")) throw new Error("اليوزر نيم مش مقبول (3-20 حرف إنجليزي وأرقام و _ و .).");
        throw new Error(errorMessage(error));
      }
      if (!updated?.length) {
        // مفيش صف اتعدّل: إما البروفايل مش موجود أو سياسة الأمان منعت التعديل
        const { data: existing } = await supabase.from("profiles").select("id").eq("id", uid).maybeSingle();
        if (existing) throw new Error("السيرفر رفض تعديل اليوزر نيم (صلاحيات قاعدة البيانات) — راجع سياسة UPDATE على جدول profiles");
        const { error: insertError } = await supabase.from("profiles").insert({ id: uid, ...patch });
        if (insertError) throw new Error(errorMessage(insertError));
      }
      setHandle(cleanHandle.toLowerCase());
      setOrigHandle(cleanHandle.toLowerCase());
      Alert.alert("اتحفظ", `اليوزر نيم بتاعك بقى @${cleanHandle} — هيظهر في البحث والمنشن.`);
    } catch (e) {
      Alert.alert("مش اتحفظ", errorMessage(e));
    } finally {
      setSavingProfile(false);
    }
  }

  async function exportData() {
    if (busy) return;
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user) throw new Error("محتاج تسجيل دخول");

      const payload: Record<string, unknown> = {
        exported_at: new Date().toISOString(),
        account: { id: user.id, email: user.email, created_at: user.created_at },
      };

      for (const t of TABLES) {
        const { data, error } = await supabase.from(t.table).select("*").eq(t.column, user.id).limit(1000);
        payload[t.table] = error ? { error: error.message } : data ?? [];
      }

      try { payload.direct_messages_gateway = await exportDms(); } catch { payload.direct_messages_gateway = { error: "unavailable" }; }

      const json = JSON.stringify(payload, null, 2);
      const file = new File(Paths.cache, `wanas-data-${Date.now()}.json`);
      if (file.exists) file.delete();
      file.create();
      file.write(json);

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "بيانات ونس" });
      } else {
        Alert.alert("تم التصدير", `الملف محفوظ في: ${file.uri}`);
      }
    } catch (e) {
      Alert.alert("التصدير مش تم", friendlyError(e, "جرّب تاني"));
    } finally {
      setBusy(false);
    }
  }

  function requestDeletion() {
    Alert.alert(
      "طلب حذف الحساب",
      "هنسجّل طلب حذف حقيقي. الحساب بيتم تعطيله ويُحذف نهائيًا بعد مراجعة فريق ونس. محتاج تأكد.",
      [
        { text: "إلغاء", style: "cancel" },
        {
          text: "سجّل الطلب",
          style: "destructive",
          onPress: async () => {
            const { data: auth } = await supabase.auth.getUser();
            const uid = auth.user?.id;
            if (!uid) return;
            const { error } = await supabase.from("content_reports").insert({
              reporter_id: uid,
              reported_user_id: uid,
              reason: "طلب حذف الحساب (Account deletion request)",
              status: "open",
            });
            if (error) {
              Alert.alert("مش تم", error.message);
              return;
            }
            Alert.alert("اتسجل الطلب", "فريق ونس هيتواصل معاك ويقفل الحساب خلال أيام. تقدر ترجع في الطلب بالتواصل مع الدعم.");
          },
        },
      ],
    );
  }

  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={12}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>حسابي وبياناتي</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 50 }} keyboardShouldPersistTaps="handled">
        <SettingsSearch />
        <View style={styles.editCard}>
          <Text style={styles.actionTitle}>تعديل بياناتي</Text>
          <Text style={styles.fieldLabel}>اليوزر نيم (@)</Text>
          <View style={styles.handleRow}>
            <Text style={styles.at}>@</Text>
            <TextInput
              value={handle}
              onChangeText={setHandle}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="username"
              placeholderTextColor={colors.muted}
              style={styles.input}
              editable={loadedProfile}
              maxLength={20}
            />
          </View>
          <IText style={{ fontSize: 11.5, textAlign: "right", color: handleState === "ok" ? colors.goldText : handleState === "idle" ? colors.muted : handleState === "checking" ? colors.muted : colors.red }}>
            {handleState === "checking" ? "بنشوف لو متاح…" : handleState === "ok" ? "متاح ✓" : handleState === "taken" ? "محجوز — جرّب واحد تاني" : handleState === "reserved" ? "الاسم ده محجوز من ونس" : handleState === "format" ? "3-20 حرف إنجليزي وأرقام و _ و . (من غير مسافات)" : "تقدر تغيّره مرة كل 14 يوم."}
          </IText>
          <Text style={styles.fieldLabel}>الاسم الظاهر</Text>
          <TextInput
            value={shownName}
            onChangeText={setShownName}
            placeholder="اسمك اللي يظهر للناس"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />
          <Text style={styles.fieldLabel}>النبذة</Text>
          <TextInput
            value={bio}
            onChangeText={setBio}
            placeholder="اكتب عن نفسك في سطر"
            placeholderTextColor={colors.muted}
            style={[styles.input, { minHeight: 64 }]}
            multiline
          />
          <Pressable style={styles.saveBtn} onPress={saveProfile} disabled={savingProfile}>
            {savingProfile ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.saveText}>احفظ التعديلات</Text>}
          </Pressable>
        </View>
        <Pressable style={styles.action} onPress={() => router.push("/profile-extras" as never)}>
          <DrawnIcon name="mic-outline" size={22} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.actionTitle}>بصمة صوتي وخصوصية البيانات</Text>
            <Text style={styles.actionSub}>سجّل مقطع صوتي، وحدّد مين يشوف مدينتك وشغلك ورابطك.</Text>
          </View>
        </Pressable>
        <Pressable style={styles.action} onPress={() => router.push("/settings-media" as never)}>
          <DrawnIcon name="play-circle-outline" size={22} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.actionTitle}>التشغيل والبيانات</Text>
            <Text style={styles.actionSub}>تشغيل تلقائي، واي فاي فقط، توفير البيانات، وجودة الصور والفيديو.</Text>
          </View>
        </Pressable>
        <Pressable style={styles.action} onPress={() => router.push("/two-factor" as never)}>
          <DrawnIcon name="shield-checkmark-outline" size={22} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.actionTitle}>التحقق بخطوتين</Text>
            <Text style={styles.actionSub}>حماية حسابك بتطبيق مصادقة (Google Authenticator).</Text>
          </View>
        </Pressable>
        <Pressable style={styles.action} onPress={exportData} disabled={busy}>
          {busy ? (
            <ActivityIndicator color={colors.goldText} />
          ) : (
            <>
              <DrawnIcon name="cloud-download-outline" size={22} color={colors.goldText} />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>صدّر بياناتي</Text>
                <Text style={styles.actionSub}>ملف JSON فيه منشوراتك وتعليقاتك وتفاعلاتك وقصصك ورسائلك.</Text>
              </View>
            </>
          )}
        </Pressable>

        <Pressable style={styles.action} onPress={exportData} disabled={busy}>
          {busy ? (
            <ActivityIndicator color={colors.goldText} />
          ) : (
            <>
              <DrawnIcon name="cloud-download-outline" size={22} color={colors.goldText} />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>نزّل نسخة من بياناتي</Text>
                <Text style={styles.actionSub}>بنجمّع رسايلك كلها (القديمة والجديدة) في ملف JSON وتشاركه.</Text>
              </View>
            </>
          )}
        </Pressable>
        <Pressable style={[styles.action, styles.danger]} onPress={requestDeletion}>
          <DrawnIcon name="trash-outline" size={22} color={colors.red} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.actionTitle, { color: colors.red }]}>اطلب حذف الحساب</Text>
            <Text style={styles.actionSub}>بيتسجّل طلب حقيقي للمراجعة، مش حذف فوري.</Text>
          </View>
        </Pressable>

        <Text style={styles.note}>
          التصدير بيقرأ بس الجداول اللي صلاحياتك (RLS) بتسمحلك تشوفها، فمفيش بيانات حد تاني في الملف.
          حذف الحساب نهائيًا محتاج صلاحية خادم عالية، عشان كده بيتسجل كطلب ويتنفّذ من فريق ونس — ده أمان لك مش نقص.
        </Text>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    action: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, padding: 15, borderWidth: 1, borderColor: colors.border },
    danger: { borderColor: colors.red },
    actionTitle: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    actionSub: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 3 },
    note: { color: colors.muted, fontSize: 10.5, textAlign: "right", lineHeight: 17, marginTop: 8 },
    editCard: { backgroundColor: colors.surface, borderRadius: 24, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 8 },
    fieldLabel: { color: colors.muted, fontSize: 11.5, textAlign: "right", marginTop: 4 },
    handleRow: { flexDirection: "row-reverse", alignItems: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 10 },
    at: { color: colors.goldText, fontSize: 15, fontWeight: "800" },
    input: { flex: 1, color: colors.text, fontSize: 13.5, paddingVertical: 10, textAlign: "right" },
    saveBtn: { backgroundColor: colors.gold, borderRadius: 999, alignItems: "center", paddingVertical: 11, marginTop: 6 },
    saveText: { color: colors.ink, fontSize: 13.5, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  }),
);
