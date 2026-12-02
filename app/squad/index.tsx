import { usePullRefresh } from "@/lib/pull-refresh";
import React, { useCallback, useEffect, useState } from "react";
import { SectionTitle, EmptyState, HeroTile } from "@/components/premium-ui";
import { IText, AppIcon } from "@/components/app-icon";
import { View, Text, StyleSheet, ScrollView, TextInput, ActivityIndicator, Alert } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, useLocalSearchParams } from "expo-router";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import {
  THEMES,
  createSquad,
  joinSquad,
  listMySquadInvites,
  listMySquads,
  respondSquadInvite,
  type Squad,
} from "@/lib/excellence";

const EMOJIS = ["👥", "🌙", "☕", "🎧", "🏠", "✨", "🫂", "🎓", "⚽", "🍵"];

type MySquad = Squad & { my_role: string };

/**
 * الشّلة — القسم 34: دائرة صغيرة (3–100 شخص) لها ونسة ومجلس مشترك،
 * بألبوم واحد مشترك، بثيمات مصرية/خليجية/شامية.
 */
export default function SquadsScreen() {
  useThemeContext();
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [squads, setSquads] = useState<MySquad[]>([]);
  const [invites, setInvites] = useState<Awaited<ReturnType<typeof listMySquadInvites>>>([]);
  const [loading, setLoading] = useState(true);
  const routeParams = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<"none" | "create" | "join">(routeParams.mode === "create" ? "create" : "none");

  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("👥");
  const [theme, setTheme] = useState<"masri" | "khaligi" | "shami">("masri");
  const [max, setMax] = useState(100);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id ?? null;
    setUserId(uid);
    if (!uid) {
      setLoading(false);
      return;
    }
    try {
      const [mine, pending] = await Promise.all([listMySquads(uid), listMySquadInvites(uid)]);
      setSquads(mine);
      setInvites(pending);
    } catch (error) {
      Alert.alert("مشكلة في التحميل", error instanceof Error ? error.message : "حاول تاني");
    } finally {
      setLoading(false);
    }
  }, []);
  const pull = usePullRefresh(() => load());

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await load();
    })();
    return () => {
      active = false;
    };
  }, [load]);

  const submitCreate = async () => {
    if (!name.trim() || name.trim().length < 2) {
      Alert.alert("اكتب اسم للشلّة", "الاسم من حرفين على الأقل");
      return;
    }
    setBusy(true);
    try {
      const id = await createSquad({ name, emoji, theme, max });
      setName("");
      setMode("none");
      await load();
      router.push({ pathname: "/squad/[id]", params: { id } });
    } catch (error) {
      Alert.alert("محصلتش الشلّة", error instanceof Error ? error.message : "");
    } finally {
      setBusy(false);
    }
  };

  const submitJoin = async () => {
    if (!code.trim()) return;
    setBusy(true);
    try {
      const id = await joinSquad(code);
      setCode("");
      setMode("none");
      await load();
      router.push({ pathname: "/squad/[id]", params: { id } });
    } catch (error) {
      Alert.alert("مش قادر أنضم", error instanceof Error ? error.message : "");
    } finally {
      setBusy(false);
    }
  };

  const respond = async (inviteId: string, squadId: string, accept: boolean) => {
    try {
      await respondSquadInvite(inviteId, squadId, accept);
      await load();
    } catch (error) {
      Alert.alert("مش قادر أرد على الدعوة", error instanceof Error ? error.message : "");
    }
  };

  return (
    <ScreenShell>
      <Header title="الشّلة" />
      <ScrollView {...pull} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <HeroTile icon="users" size={56} />
          <View style={{ flex: 1 }}>
            <Text style={styles.heroTitle}>الشّلة — دايرتك الصغيرة</Text>
            <Text style={styles.heroSub}>
              من 3 لـ 100 شخص بس، ليهم ونسة ومجلس مشترك وألبوم واحد. مفيش غرباء، مفيش زحمة — ونستك مع ناسك.
            </Text>
          </View>
        </View>

        {invites.length > 0 && (
          <View style={styles.inviteBox}>
            <Text style={styles.inviteTitle}>عندك {invites.length} دعوة شلّة</Text>
            {invites.map((inv) => (
              <View key={inv.id} style={styles.inviteRow}>
                <IText style={styles.inviteName}>
                  {inv.squads?.emoji ?? "👥"} {inv.squads?.name ?? "شلّة"}
                </IText>
                <View style={styles.inviteActions}>
                  <Pressable style={styles.acceptBtn} onPress={() => respond(inv.id, inv.squad_id, true)}>
                    <Text style={styles.acceptText}>انضم</Text>
                  </Pressable>
                  <Pressable style={styles.declineBtn} onPress={() => respond(inv.id, inv.squad_id, false)}>
                    <Text style={styles.declineText}>بعدين</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}

        {mode === "none" && (
          <View style={styles.actions}>
            <Pressable style={styles.actionBtn} onPress={() => setMode("create")}>
              <AppIcon name="sparkle" size={20} />
              <Text style={styles.actionText}>أنشئ شلّة</Text>
            </Pressable>
            <Pressable style={[styles.actionBtn, styles.actionGhost]} onPress={() => setMode("join")}>
              <AppIcon name="door" size={20} />
              <Text style={[styles.actionText, { color: colors.text }]}>انضم بكود</Text>
            </Pressable>
          </View>
        )}

        {mode === "create" && (
          <View style={styles.form}>
            <Text style={styles.label}>اسم الشلّة</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="مثلًا: شلّة القهوة"
              placeholderTextColor={colors.muted}
              style={styles.input}
              textAlign="right"
              maxLength={40}
            />
            <Text style={styles.label}>الأيقونة</Text>
            <View style={styles.chipRow}>
              {EMOJIS.map((e) => (
                <Pressable key={e} onPress={() => setEmoji(e)} style={[styles.emojiChip, emoji === e && styles.chipActive]}>
                  <IText style={{ fontSize: 18 }}>{e}</IText>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>الثيم</Text>
            <View style={styles.chipRow}>
              {THEMES.map((t) => (
                <Pressable key={t.key} onPress={() => setTheme(t.key)} style={[styles.chip, theme === t.key && styles.chipActive]}>
                  <IText style={[styles.chipText, theme === t.key && { color: colors.ink }]}>
                    {t.emoji} {t.label}
                  </IText>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>أقصى عدد ({max})</Text>
            <View style={styles.chipRow}>
              {[3, 5, 8, 10, 15, 25, 50, 100].map((n) => (
                <Pressable key={n} onPress={() => setMax(n)} style={[styles.chip, max === n && styles.chipActive]}>
                  <Text style={[styles.chipText, max === n && { color: colors.ink }]}>{n}</Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.formActions}>
              <Pressable style={styles.primary} onPress={submitCreate} disabled={busy}>
                {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>اعمل الشلّة</Text>}
              </Pressable>
              <Pressable onPress={() => setMode("none")} style={styles.cancel}>
                <Text style={styles.cancelText}>إلغاء</Text>
              </Pressable>
            </View>
          </View>
        )}

        {mode === "join" && (
          <View style={styles.form}>
            <Text style={styles.label}>كود الدعوة</Text>
            <TextInput
              value={code}
              onChangeText={setCode}
              placeholder="اكتب الكود اللي وصلك"
              placeholderTextColor={colors.muted}
              style={styles.input}
              textAlign="right"
              autoCapitalize="none"
            />
            <View style={styles.formActions}>
              <Pressable style={styles.primary} onPress={submitJoin} disabled={busy}>
                {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>انضم</Text>}
              </Pressable>
              <Pressable onPress={() => setMode("none")} style={styles.cancel}>
                <Text style={styles.cancelText}>إلغاء</Text>
              </Pressable>
            </View>
          </View>
        )}

        <SectionTitle icon="users" title="شللي" />
        {loading ? (
          <ActivityIndicator color={colors.goldText} style={{ marginTop: 20 }} />
        ) : squads.length === 0 ? (
          <EmptyState icon="users" text="لسه مش في شلّة. اعمل واحدة وابعت الكود لأصحابك القريبين." />
        ) : (
          squads.map((s) => (
            <Pressable
              key={s.id}
              style={styles.squadCard}
              onPress={() => router.push({ pathname: "/squad/[id]", params: { id: s.id } })}
            >
              <View style={styles.squadEmojiWrap}>
                <IText style={{ fontSize: 24 }}>{s.emoji}</IText>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.squadName}>{s.name}</Text>
                <Text style={styles.squadMeta}>
                  {THEMES.find((t) => t.key === s.theme)?.label} · لحد {s.max_members} شخص ·{" "}
                  {s.my_role === "owner" ? "أنت المالك" : s.my_role === "admin" ? "مشرف" : "عضو"}
                </Text>
              </View>
              <Ionicons name="chevron-back" size={18} color={colors.muted} />
            </Pressable>
          ))
        )}
        {userId ? null : <EmptyState icon="lock" text="سجّل دخولك عشان تستخدم الشّلة." />}
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  body: { padding: 16, paddingBottom: 40, gap: 12 },
  hero: { flexDirection: "row-reverse", gap: 12, backgroundColor: colors.surface, borderRadius: 24, padding: 16, borderWidth: 1, borderColor: colors.border, alignItems: "center" },
  heroEmoji: { fontSize: 30 },
  heroTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  heroSub: { color: colors.muted, fontSize: 12.5, textAlign: "right", lineHeight: 19, marginTop: 4 },
  inviteBox: { backgroundColor: "#F2C85B14", borderRadius: 16, padding: 12, gap: 8, borderWidth: 1, borderColor: "#F2C85B44" },
  inviteTitle: { color: colors.goldText, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 13, textAlign: "right" },
  inviteRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  inviteName: { color: colors.text, fontSize: 13 },
  inviteActions: { flexDirection: "row-reverse", gap: 6 },
  acceptBtn: { backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  acceptText: { color: colors.ink, fontSize: 12, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  declineBtn: { paddingHorizontal: 10, paddingVertical: 6 },
  declineText: { color: colors.muted, fontSize: 12 },
  actions: { flexDirection: "row-reverse", gap: 8 },
  actionBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: colors.gold, borderRadius: 999, paddingVertical: 12 },
  actionGhost: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
  actionText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 13 },
  form: { backgroundColor: colors.surface, borderRadius: 18, padding: 14, gap: 8, borderWidth: 1, borderColor: colors.border },
  label: { color: colors.muted, fontSize: 11.5, textAlign: "right" },
  input: { backgroundColor: colors.surface2, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: colors.text, fontSize: 13 },
  chipRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
  chip: { backgroundColor: colors.surface2, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: colors.border },
  emojiChip: { backgroundColor: colors.surface2, borderRadius: 12, padding: 6, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.gold, borderColor: colors.goldText },
  chipText: { color: colors.text, fontSize: 12 },
  formActions: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginTop: 6 },
  primary: { flex: 1, backgroundColor: colors.gold, borderRadius: 999, paddingVertical: 11, alignItems: "center" },
  primaryText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold", fontSize: 13 },
  cancel: { paddingHorizontal: 14, paddingVertical: 10 },
  cancelText: { color: colors.muted, fontSize: 13 },
  sectionTitle: { color: colors.text, fontSize: 22, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", marginTop: 6 },
  empty: { color: colors.muted, fontSize: 12.5, textAlign: "center", marginTop: 14, lineHeight: 20 },
  squadCard: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderRadius: 24, padding: 12, borderWidth: 1, borderColor: colors.border },
  squadEmojiWrap: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  squadName: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
  squadMeta: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 2 },
})));
