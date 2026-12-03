import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Alert, TextInput } from "react-native";
import { RefreshControl } from "@/components/sound-refresh-control";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { ModCaseCard, type ModCase } from "@/components/mod-case-card";
import { VerificationBadge, BADGE_TONES, BADGE_LABELS } from "@/components/verification-badge";

import { friendlyError } from "@/lib/error-text";
type Queue = "reports" | "councils" | "verify" | "audit" | "auto";
type VReq = { id: string; user_id: string; reason: string | null; link_url: string | null; created_at: string };

type Report = {
  id: string;
  reason: string | null;
  status: string | null;
  kind: string | null;
  created_at: string;
  reporter_id: string | null;
  reported_user_id: string | null;
  post_id: string | null;
  comment_id: string | null;
};

type CouncilReport = {
  id: string;
  reason: string | null;
  created_at: string;
  reporter_id: string | null;
  room_id: string | null;
};

type AuditRow = {
  id: string;
  admin_id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  reason: string | null;
  created_at: string;
};

type Content = { id: string; body: string | null; media_type: string | null; author_id: string | null };

const ACTION_LABEL: Record<string, string> = {
  dismiss: "تجاهل البلاغ",
  hide_content: "إخفاء المحتوى",
  restore_content: "استرجاع المحتوى",
  warn_user: "تنبيه الحساب",
  ban_user: "حظر الحساب",
  unban_user: "رفع الحظر",
  note: "ملاحظة",
};

const TARGET_LABEL: Record<string, string> = {
  post: "منشور",
  comment: "تعليق",
  message: "رسالة",
  story: "لقطة",
  council: "مجلس",
  page: "صفحة",
  user: "حساب",
  report: "بلاغ",
};

const REASON_LABEL: Record<string, string> = {
  spam: "إزعاج/سبام",
  harassment: "تحرش أو تنمر",
  hate: "خطاب كراهية",
  violence: "عنف",
  sexual: "محتوى غير لائق",
  scam: "نصب",
  other: "سبب آخر",
};

function when(iso: string) {
  return new Date(iso).toLocaleString("ar-EG-u-nu-latn", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * لوحة الإشراف — مركز الأمان للإدارة (القسم 34 من الدليل).
 * طوابير البلاغات (منشورات/تعليقات + مجالس) + إجراءات + سجل تدقيق.
 * كل البيانات من RLS الحقيقية: الأدمن بس يشوف الطوابير والسجل.
 */
export default function ModerationScreen() {
  useThemeContext();
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [queue, setQueue] = useState<Queue>("reports");
  const [reports, setReports] = useState<Report[]>([]);
  const [councils, setCouncils] = useState<CouncilReport[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [vreqs, setVreqs] = useState<VReq[]>([]);
  const [autoCases, setAutoCases] = useState<ModCase[]>([]);
  const [vTone, setVTone] = useState<Record<string, string>>({});
  const [contents, setContents] = useState<Record<string, Content>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      setMe(uid);
      if (!uid) {
        setIsAdmin(false);
        return;
      }

      const { data: adminRow } = await supabase
        .from("admins")
        .select("user_id, role")
        .eq("user_id", uid)
        .maybeSingle();
      const admin = !!adminRow;
      setIsAdmin(admin);
      if (!admin) return;

      const [rep, maj, aud] = await Promise.all([
        supabase
          .from("content_reports")
          .select("id, reason, status, kind, created_at, reporter_id, reported_user_id, post_id, comment_id")
          .order("created_at", { ascending: false })
          .limit(80),
        supabase
          .from("majlis_reports")
          .select("id, reason, created_at, reporter_id, room_id")
          .order("created_at", { ascending: false })
          .limit(60),
        supabase
          .from("moderation_actions")
          .select("id, admin_id, action, target_type, target_id, reason, created_at")
          .order("created_at", { ascending: false })
          .limit(80),
      ]);

      if (rep.error) setError(rep.error.message);
      const list = (rep.data ?? []) as Report[];
      setReports(list);
      setCouncils((maj.data ?? []) as CouncilReport[]);
      setAudit((aud.data ?? []) as AuditRow[]);
      {
        // الإشراف التلقائي: الحالات المفتوحة (مخفي/حظر/مراجعة)، اللي عليها اعتراض، واللي ما اتفحصتش
        const { data: ac } = await supabase.from("mod_cases").select("id, kind, content_id, author_id, source, state, confidence, category, appeal_state, appeal_text, appealed_at, created_at")
          .or("state.in.(hidden,banned,review,skipped),appeal_state.eq.pending").order("created_at", { ascending: false }).limit(60);
        const al = ((ac ?? []) as ModCase[]).sort((a, b) => Number(b.appeal_state === "pending") - Number(a.appeal_state === "pending") || (a.created_at < b.created_at ? 1 : -1));
        setAutoCases(al);
        const aids = Array.from(new Set(al.map((x) => x.author_id)));
        if (aids.length) {
          const { data: ap } = await supabase.from("profiles").select("id, display_name, username").in("id", aids);
          setNames((prev) => ({ ...prev, ...Object.fromEntries(((ap ?? []) as { id: string; display_name: string | null; username: string | null }[]).map((x) => [x.id, x.display_name || x.username || "—"])) }));
        }
      }
      {
        const { data: vr } = await supabase.from("verification_requests").select("id, user_id, reason, link_url, created_at").eq("status", "pending").order("created_at", { ascending: false }).limit(50);
        const vl = (vr ?? []) as VReq[];
        setVreqs(vl);
        const ids = vl.map((v) => v.user_id);
        if (ids.length) {
          const { data: pr } = await supabase.from("profiles").select("id, display_name, username").in("id", ids);
          setNames((prev) => ({ ...prev, ...Object.fromEntries(((pr ?? []) as { id: string; display_name: string | null; username: string | null }[]).map((x) => [x.id, x.display_name || x.username || "—"])) }));
        }
      }

      const postIds = Array.from(new Set(list.map((r) => r.post_id).filter(Boolean))) as string[];
      const commentIds = Array.from(new Set(list.map((r) => r.comment_id).filter(Boolean))) as string[];
      const found: Record<string, Content> = {};

      if (postIds.length) {
        const { data } = await supabase.from("posts").select("id, body, media_type, author_id").in("id", postIds);
        for (const p of (data ?? []) as Content[]) found[p.id] = p;
      }
      if (commentIds.length) {
        const { data } = await supabase.from("comments").select("id, body, author_id").in("id", commentIds);
        for (const c of (data ?? []) as Content[]) found[c.id] = c;
      }
      setContents(found);

      const userIds = Array.from(
        new Set([
          ...list.map((r) => r.reported_user_id),
          ...list.map((r) => r.reporter_id),
          ...list.map((r) => (r.post_id ? found[r.post_id]?.author_id : null)),
          ...list.map((r) => (r.comment_id ? found[r.comment_id]?.author_id : null)),
        ].filter(Boolean) as string[]),
      );
      if (userIds.length) {
        const { data: profs } = await supabase.from("profiles").select("id, username, display_name").in("id", userIds);
        setNames((prev) => ({
          ...prev,
          ...Object.fromEntries(
            (profs ?? []).map((p) => [
              p.id as string,
              (p.display_name ?? p.username ?? "مستخدم") as string,
            ]),
          ),
        }));
      }
    } catch (e) {
      setError(friendlyError(e, "تعذّر تحميل لوحة الإشراف"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = useCallback(async () => {
    setBusy("claim");
    const { data, error: err } = await supabase.rpc("claim_moderation_owner");
    setBusy(null);
    if (err) {
      Alert.alert("مش تم", err.message);
      return;
    }
    if (data === true) {
      Alert.alert("تم", "انت بقت مالك لوحة الإشراف.");
      await load();
    } else {
      Alert.alert("مش متاح", "التأسيس متاح مرة واحدة لبريد المالك، أو في أدمن موجود بالفعل.");
    }
  }, [load]);

  const log = useCallback(
    async (row: {
      action: string;
      target_type: string;
      target_id: string | null;
      report_source?: string | null;
      report_id?: string | null;
      reason?: string | null;
    }) => {
      if (!me) return null;
      const { error: err } = await supabase.from("moderation_actions").insert({
        admin_id: me,
        action: row.action,
        target_type: row.target_type,
        target_id: row.target_id,
        report_source: row.report_source ?? null,
        report_id: row.report_id ?? null,
        reason: row.reason ?? null,
      });
      return err?.message ?? null;
    },
    [me],
  );

  const setReportStatus = useCallback(async (id: string, status: string) => {
    const { error: err } = await supabase.from("content_reports").update({ status }).eq("id", id);
    return err?.message ?? null;
  }, []);

  const notify = useCallback(async (userId: string, title: string, body: string) => {
    const { error: err } = await supabase.from("notifications").insert({
      recipient_id: userId,
      kind: "moderation",
      payload: { title, body },
    });
    return err?.message ?? null;
  }, []);

  const hideContent = useCallback(
    async (r: Report, hide: boolean) => {
      const targetType = r.comment_id ? "comment" : "post";
      const targetId = r.comment_id ?? r.post_id;
      if (!targetId) return;
      setBusy(r.id);
      const table = targetType === "comment" ? "comments" : "posts";
      const { error: err } = await supabase
        .from(table)
        .update({ deleted_at: hide ? new Date().toISOString() : null })
        .eq("id", targetId);
      let message = err?.message ?? null;
      if (!message) {
        message =
          (await log({
            action: hide ? "hide_content" : "restore_content",
            target_type: targetType,
            target_id: targetId,
            report_source: "content_reports",
            report_id: r.id,
            reason: note.trim() || r.reason,
          })) ?? null;
      }
      if (!message) message = await setReportStatus(r.id, hide ? "actioned" : "resolved");
      setBusy(null);
      if (message) Alert.alert("مش تم", message);
      setNote("");
      setOpenId(null);
      await load();
    },
    [log, note, setReportStatus, load],
  );

  const dismiss = useCallback(
    async (r: Report) => {
      setBusy(r.id);
      let message = await setReportStatus(r.id, "dismissed");
      if (!message) {
        message =
          (await log({
            action: "dismiss",
            target_type: r.comment_id ? "comment" : "post",
            target_id: r.comment_id ?? r.post_id,
            report_source: "content_reports",
            report_id: r.id,
            reason: note.trim() || r.reason,
          })) ?? null;
      }
      setBusy(null);
      if (message) Alert.alert("مش تم", message);
      setNote("");
      setOpenId(null);
      await load();
    },
    [log, note, setReportStatus, load],
  );

  const warn = useCallback(
    async (r: Report) => {
      const uid = r.reported_user_id ?? (r.post_id ? contents[r.post_id]?.author_id : null) ?? null;
      if (!uid) {
        Alert.alert("مش متاح", "البلاغ مش مربوط بحساب.");
        return;
      }
      setBusy(r.id);
      let message = await notify(
        uid,
        "تنبيه من الإشراف",
        "محتواك اتشاف من فريق الإشراف ومخالف لقواعد ونس. راجع القواعد عشان حسابك يفضل سليم.",
      );
      if (!message) {
        message =
          (await log({
            action: "warn_user",
            target_type: "user",
            target_id: uid,
            report_source: "content_reports",
            report_id: r.id,
            reason: note.trim() || r.reason,
          })) ?? null;
      }
      if (!message) message = await setReportStatus(r.id, "actioned");
      setBusy(null);
      if (message) Alert.alert("مش تم", message);
      setNote("");
      setOpenId(null);
      await load();
    },
    [contents, log, note, notify, setReportStatus, load],
  );

  const ban = useCallback(
    async (r: Report) => {
      const uid = r.reported_user_id ?? (r.post_id ? contents[r.post_id]?.author_id : null) ?? null;
      if (!uid) {
        Alert.alert("مش متاح", "البلاغ مش مربوط بحساب.");
        return;
      }
      Alert.alert("حظر الحساب", "الحساب مش هيقدر ينشر ولا يبعت رسائل. تقدر ترفع الحظر بعدين.", [
        { text: "إلغاء", style: "cancel" },
        {
          text: "احظر",
          style: "destructive",
          onPress: async () => {
            setBusy(r.id);
            const { error: err } = await supabase
              .from("user_bans")
              .upsert({ user_id: uid, banned_by: me, reason: note.trim() || r.reason, expires_at: null });
            let message = err?.message ?? null;
            if (!message) {
              message =
                (await log({
                  action: "ban_user",
                  target_type: "user",
                  target_id: uid,
                  report_source: "content_reports",
                  report_id: r.id,
                  reason: note.trim() || r.reason,
                })) ?? null;
            }
            if (!message) message = await setReportStatus(r.id, "actioned");
            setBusy(null);
            if (message) Alert.alert("مش تم", message);
            setNote("");
            setOpenId(null);
            await load();
          },
        },
      ]);
    },
    [contents, log, me, note, setReportStatus, load],
  );

  const closeCouncil = useCallback(
    async (r: CouncilReport) => {
      if (!r.room_id) return;
      setBusy(r.id);
      const { error: err } = await supabase.from("majlis_rooms").update({ status: "closed" }).eq("id", r.room_id);
      let message = err?.message ?? null;
      if (!message) {
        message =
          (await log({
            action: "hide_content",
            target_type: "council",
            target_id: r.room_id,
            report_source: "majlis_reports",
            report_id: r.id,
            reason: r.reason,
          })) ?? null;
      }
      setBusy(null);
      if (message) Alert.alert("مش تم", message);
      await load();
    },
    [log, load],
  );

  const openReports = useMemo(
    () => reports.filter((r) => !r.status || !["dismissed", "resolved"].includes(r.status)),
    [reports],
  );
  const doneReports = useMemo(
    () => reports.filter((r) => r.status && ["dismissed", "resolved"].includes(r.status)),
    [reports],
  );

  function targetPreview(r: Report) {
    const c = r.comment_id ? contents[r.comment_id] : r.post_id ? contents[r.post_id] : undefined;
    if (!c) return "المحتوى اتشال أو مش متاح";
    const body = (c.body ?? "").trim();
    const kind = c.media_type && c.media_type !== "text" ? `[${c.media_type}]` : "";
    return `${kind} ${body || "(بدون نص)"}`.trim().slice(0, 140);
  }

  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={12}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>لوحة الإشراف</Text>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
            tintColor={colors.goldText}
          />
        }
      >
        {loading && <ActivityIndicator color={colors.goldText} />}
        {!!error && <Text style={styles.error}>{error}</Text>}

        {isAdmin === false && !loading && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>الشاشة دي للإدارة</Text>
            <Text style={styles.cardMeta}>
              لو انت مالك ونس، تقدر تأسس اللوحة مرة واحدة بحسابك. بعد كده كل الإجراءات بتتسجل باسمك في سجل التدقيق.
            </Text>
            <Pressable onPress={claim} disabled={busy === "claim"} style={styles.primaryBtn}>
              <Text style={styles.primaryText}>{busy === "claim" ? "بيتأسس..." : "أسّس اللوحة كمالك"}</Text>
            </Pressable>
          </View>
        )}

        {isAdmin && (
          <>
            <View style={styles.tabs}>
              {(
                [
                  ["reports", `بلاغات (${openReports.length})`],
                  ["councils", `مجالس (${councils.length})`],
                  ["auto", `تلقائي (${autoCases.length})`],
                  ["verify", `توثيق (${vreqs.length})`],
                  ["audit", `السجل (${audit.length})`],
                ] as [Queue, string][]
              ).map(([key, label]) => (
                <Pressable
                  key={key}
                  onPress={() => setQueue(key)}
                  style={[styles.tab, queue === key && styles.tabActive]}
                >
                  <Text style={[styles.tabText, queue === key && styles.tabTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>

            {queue === "auto" && (
              <>
                {autoCases.length === 0 && <Text style={styles.empty}>مفيش حالات تلقائية مفتوحة.</Text>}
                {autoCases.map((c) => (
                  <ModCaseCard key={c.id} c={c} name={names[c.author_id] ?? "—"} onChanged={() => void load()} />
                ))}
              </>
            )}

            {queue === "verify" && (
              <>
                {vreqs.length === 0 && <Text style={styles.empty}>مفيش طلبات توثيق مفتوحة.</Text>}
                {vreqs.map((v) => {
                  const tone = vTone[v.id] ?? "yellow";
                  return (
                    <View key={v.id} style={styles.card}>
                      <View style={styles.cardHeader}>
                        <VerificationBadge tone={tone} size={20} />
                        <Text style={styles.cardTitle}>{names[v.user_id] ?? "—"} · {BADGE_LABELS[tone as keyof typeof BADGE_LABELS] ?? ""}</Text>
                      </View>
                      <Text style={styles.body}>{v.reason ?? "—"}</Text>
                      {!!v.link_url && <Text style={styles.cardMeta}>{v.link_url}</Text>}
                      <View style={{ flexDirection: "row-reverse", flexWrap: "wrap", gap: 10 }}>
                        {BADGE_TONES.map((t) => (
                          <Pressable key={t} onPress={() => setVTone((m) => ({ ...m, [v.id]: t }))} style={{ opacity: tone === t ? 1 : 0.45 }}>
                            <VerificationBadge tone={t} size={28} />
                          </Pressable>
                        ))}
                      </View>
                      <View style={styles.actions}>
                        <Pressable
                          style={styles.actionBtn}
                          disabled={busy === v.id}
                          onPress={async () => {
                            setBusy(v.id);
                            const { error: e } = await supabase.rpc("review_verification", { p_request: v.id, p_approve: false, p_tone: tone });
                            setBusy(null);
                            if (e) Alert.alert("فشل", e.message); else void load();
                          }}
                        >
                          <Text style={styles.actionText}>رفض</Text>
                        </Pressable>
                        <Pressable
                          style={styles.actionBtn}
                          disabled={busy === v.id}
                          onPress={async () => {
                            setBusy(v.id);
                            const { error: e } = await supabase.rpc("review_verification", { p_request: v.id, p_approve: true, p_tone: tone });
                            setBusy(null);
                            if (e) Alert.alert("فشل", e.message); else void load();
                          }}
                        >
                          <Text style={styles.actionText}>وثّق بالشارة دي</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </>
            )}

            {queue === "reports" && (
              <>
                {openReports.length === 0 && <Text style={styles.empty}>مفيش بلاغات مفتوحة. الطوابير فاضية.</Text>}
                {openReports.map((r) => (
                  <View key={r.id} style={styles.card}>
                    <View style={styles.cardHeader}>
                      <Ionicons name="flag-outline" size={16} color={colors.goldText} />
                      <Text style={styles.cardTitle}>
                        {REASON_LABEL[r.reason ?? ""] ?? r.reason ?? "بلاغ"} · {r.comment_id ? "تعليق" : "منشور"}
                      </Text>
                    </View>
                    <Text style={styles.body}>{targetPreview(r)}</Text>
                    <Text style={styles.cardMeta}>
                      صاحب المحتوى: {names[r.reported_user_id ?? ""] ?? "—"} · بلّغ: {names[r.reporter_id ?? ""] ?? "—"} ·{" "}
                      {when(r.created_at)}
                    </Text>

                    {openId === r.id && (
                      <TextInput
                        value={note}
                        onChangeText={setNote}
                        placeholder="سبب الإجراء (اختياري)"
                        placeholderTextColor={colors.muted}
                        style={styles.input}
                        multiline
                      />
                    )}

                    <View style={styles.actions}>
                      <Pressable onPress={() => setOpenId(openId === r.id ? null : r.id)} style={styles.actionBtn}>
                        <Text style={styles.actionText}>سبب</Text>
                      </Pressable>
                      <Pressable onPress={() => dismiss(r)} disabled={busy === r.id} style={styles.actionBtn}>
                        <Text style={styles.actionText}>تجاهل</Text>
                      </Pressable>
                      <Pressable onPress={() => hideContent(r, true)} disabled={busy === r.id} style={styles.actionBtn}>
                        <Text style={styles.actionText}>إخفاء</Text>
                      </Pressable>
                      <Pressable onPress={() => hideContent(r, false)} disabled={busy === r.id} style={styles.actionBtn}>
                        <Text style={styles.actionText}>استرجاع</Text>
                      </Pressable>
                      <Pressable onPress={() => warn(r)} disabled={busy === r.id} style={styles.actionBtn}>
                        <Text style={styles.actionText}>تنبيه</Text>
                      </Pressable>
                      <Pressable onPress={() => ban(r)} disabled={busy === r.id} style={[styles.actionBtn, styles.dangerBtn]}>
                        <Text style={[styles.actionText, { color: colors.red }]}>حظر</Text>
                      </Pressable>
                    </View>
                  </View>
                ))}

                {doneReports.length > 0 && (
                  <>
                    <Text style={styles.section}>اتقفلت ({doneReports.length})</Text>
                    {doneReports.slice(0, 10).map((r) => (
                      <View key={r.id} style={styles.row}>
                        <Text style={styles.rowName} numberOfLines={1}>
                          {REASON_LABEL[r.reason ?? ""] ?? r.reason ?? "بلاغ"} · {r.status}
                        </Text>
                        <Text style={styles.rowMeta}>{when(r.created_at)}</Text>
                      </View>
                    ))}
                  </>
                )}
              </>
            )}

            {queue === "councils" && (
              <>
                {councils.length === 0 && <Text style={styles.empty}>مفيش بلاغات مجالس.</Text>}
                {councils.map((r) => (
                  <View key={r.id} style={styles.card}>
                    <View style={styles.cardHeader}>
                      <Ionicons name="mic-outline" size={16} color={colors.goldText} />
                      <Text style={styles.cardTitle}>{REASON_LABEL[r.reason ?? ""] ?? r.reason ?? "بلاغ مجلس"}</Text>
                    </View>
                    <Text style={styles.cardMeta}>
                      بلّغ: {names[r.reporter_id ?? ""] ?? "—"} · {when(r.created_at)}
                    </Text>
                    <View style={styles.actions}>
                      <Pressable onPress={() => closeCouncil(r)} disabled={busy === r.id} style={[styles.actionBtn, styles.dangerBtn]}>
                        <Text style={[styles.actionText, { color: colors.red }]}>اقفل المجلس</Text>
                      </Pressable>
                    </View>
                  </View>
                ))}
              </>
            )}

            {queue === "audit" && (
              <>
                {audit.length === 0 && <Text style={styles.empty}>السجل فاضي — كل إجراء إشرافي بيتسجل هنا.</Text>}
                {audit.map((a) => (
                  <View key={a.id} style={styles.row}>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={styles.rowName}>
                        {ACTION_LABEL[a.action] ?? a.action} · {TARGET_LABEL[a.target_type] ?? a.target_type}
                      </Text>
                      <Text style={styles.rowMeta}>
                        {when(a.created_at)}
                        {a.reason ? ` · ${a.reason}` : ""}
                      </Text>
                    </View>
                  </View>
                ))}
              </>
            )}

            <Text style={styles.note}>
              كل إجراء بيتسجل في سجل التدقيق باسمك ومش بيتعدل ولا بيتمسح. الحظر بيتنفذ في قاعدة البيانات نفسها،
              فالحساب المحظور ما يقدرش ينشر ولا يبعت رسائل. المحتوى المخفي بيرجع بزرار «استرجاع».
            </Text>
          </>
        )}
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    tabs: { flexDirection: "row-reverse", gap: 8 },
    tab: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    tabActive: { borderColor: colors.goldText },
    tabText: { color: colors.muted, fontSize: 12 },
    tabTextActive: { color: colors.goldText, fontFamily: "Cairo_700Bold" },
    section: { color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 6 },
    card: { backgroundColor: colors.surface, borderRadius: 24, padding: 14, gap: 8, borderWidth: 1, borderColor: colors.border },
    cardHeader: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
    cardTitle: { color: colors.text, fontSize: 13.5, flex: 1, textAlign: "right", fontFamily: "Cairo_700Bold" },
    body: { color: colors.text, fontSize: 12.5, textAlign: "right", lineHeight: 20 },
    cardMeta: { color: colors.muted, fontSize: 10.5, textAlign: "right" },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 10,
      color: colors.text,
      fontSize: 12.5,
      textAlign: "right",
      minHeight: 44,
    },
    actions: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    actionBtn: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
    },
    dangerBtn: { borderColor: colors.red },
    actionText: { color: colors.text, fontSize: 11.5 },
    primaryBtn: { backgroundColor: colors.goldText, borderRadius: 999, paddingVertical: 11, alignItems: "center" },
    primaryText: { color: "#1A1206", fontSize: 13, fontFamily: "Cairo_700Bold" },
    row: {
      flexDirection: "row-reverse",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 13,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 8,
    },
    rowName: { color: colors.text, fontSize: 12.5, textAlign: "right" },
    rowMeta: { color: colors.muted, fontSize: 10.5, textAlign: "right" },
    empty: { color: colors.muted, fontSize: 12, textAlign: "right" },
    error: { color: colors.red, fontSize: 12, textAlign: "center" },
    note: { color: colors.muted, fontSize: 10.5, textAlign: "right", lineHeight: 17, marginTop: 10 },
  }),
);
