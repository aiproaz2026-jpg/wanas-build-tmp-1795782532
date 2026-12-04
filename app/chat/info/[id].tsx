import { createAudioPlayer } from "expo-audio";
import { useKeyboardLift } from "@/lib/keyboard-lift";
import { SectionTitle, DrawnIcon } from "@/components/premium-ui";
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Switch, Modal, Linking, TextInput, Image } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { parseMediaRef } from "@/lib/media";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenShell, Avatar, VerificationBadge } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { categoryColors } from "@/constants/brand";
import { supabase } from "@/lib/supabase";
import { designedAlert, showSnack } from "@/lib/dialog";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { createSquad, inviteToSquad } from "@/lib/excellence";
import { RINGTONES, loadMessageState, updateMessageState, withConversation, type ConversationPreference } from "@/lib/chat-preferences";
import { friendlyError } from "@/lib/error-text";
import { listDms, mergeDms, mediaDms, searchDms } from "@/lib/dm-gw";
type PinnedRow = { id: string; body: string | null; media_type: string | null; created_at: string };

type Peer = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  is_verified: boolean | null;
  verification_tone: string | null;
};

/**
 * ركن الونسة — القسم 20. الضغط على اسم الشخص بأعلى المحادثة يفتح هنا:
 * معلومات المحادثة، الوسائط المشتركة، كتم، حظر، إبلاغ، وتفاصيل الحساب.
 */
export default function ChatInfoScreen() {
  const { lift } = useKeyboardLift();
  useThemeContext();
  const { id: peerId, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const router = useRouter();
  const [peer, setPeer] = useState<Peer | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [counts, setCounts] = useState({ messages: 0, media: 0, files: 0 });
  const [error, setError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<ConversationPreference>({});
  const [sharedType, setSharedType] = useState<"media" | "links" | "files" | null>(null);
  const [sharedRows, setSharedRows] = useState<{ id: string; body: string | null; media_type: string | null; media_url: string | null; created_at: string }[]>([]);
  const [sharedLoading, setSharedLoading] = useState(false);
  const [sharedThumbs, setSharedThumbs] = useState<Record<string, string>>({});
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [pinnedLoading, setPinnedLoading] = useState(false);
  const [pinnedRows, setPinnedRows] = useState<PinnedRow[]>([]);
  const insets = useSafeAreaInsets();

  // صور الوسائط المشتركة: روابط موقعة للعرض في الشبكة
  useEffect(() => {
    if (sharedType !== "media" || !sharedRows.length) return;
    let active = true;
    void (async () => {
      const next: Record<string, string> = {};
      for (const row of sharedRows.slice(0, 30)) {
        if (!row.media_url || !row.media_type?.startsWith("image")) continue;
        if (/^https?:\/\//i.test(row.media_url)) { next[row.id] = row.media_url; continue; }
        const ref = parseMediaRef(row.media_url);
        const { data } = await supabase.storage.from(ref.bucket).createSignedUrl(ref.path, 1800);
        if (data?.signedUrl) next[row.id] = data.signedUrl;
      }
      if (active) setSharedThumbs(next);
    })();
    return () => { active = false; };
  }, [sharedRows, sharedType]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        const uid = auth.user?.id ?? null;
        if (active) setMe(uid);
        if (uid) {
          const state = await loadMessageState(uid);
          if (active) setPreferences(state.conversations[peerId] ?? {});
        }

        const { data: p, error: perr } = await supabase
          .from("profiles")
          .select("id, username, display_name, avatar_url, bio, is_verified, verification_tone")
          .eq("id", peerId)
          .single();
        if (perr) throw perr;
        if (active) setPeer(p as Peer);

        if (!uid) return;

        const { data: msgs } = await supabase
          .from("direct_messages")
          .select("id, media_type")
          .or(
            `and(sender_id.eq.${uid},recipient_id.eq.${peerId}),and(sender_id.eq.${peerId},recipient_id.eq.${uid})`
          )
          .limit(1000);

        const gwAll = await listDms(peerId, { limit: 200 });
        const allMsgs = mergeDms([...(msgs ?? []).map((m) => ({ ...m, created_at: "" }))] as { id: string; media_type: string | null; created_at: string }[], (gwAll.data?.messages ?? []) as { id: string; media_type: string | null; created_at: string }[]);
        const media = allMsgs.filter((m) => !!m.media_type).length;
        const files = allMsgs.filter((m) => m.media_type === "file").length;
        if (active) setCounts({ messages: allMsgs.length, media, files });

        const { data: pref } = await supabase
          .from("muted_users")
          .select("muter_id")
          .eq("muter_id", uid)
          .eq("muted_user_id", peerId)
          .maybeSingle();
        if (active) setMuted(!!pref);
      } catch (e) {
        if (active) setError(friendlyError(e, "تعذّر تحميل الركن"));
      }
    })();
    return () => {
      active = false;
    };
  }, [peerId]);

  async function setConversationPreference(key: keyof ConversationPreference, value: boolean) {
    if (!me) return;
    try {
      const state = await updateMessageState(me, (current) => withConversation(current, peerId, { [key]: value }));
      setPreferences(state.conversations[peerId] ?? {});
    } catch {
      designedAlert("تعذّر الحفظ", "ما قدرناش نحفظ إعداد المحادثة على الجهاز.");
    }
  }

  async function patchPref(patch: ConversationPreference) {
    if (!me) return;
    try {
      const state = await updateMessageState(me, (current) => withConversation(current, peerId, patch));
      setPreferences(state.conversations[peerId] ?? {});
    } catch {
      designedAlert("تعذّر الحفظ", "ما قدرناش نحفظ الإعداد على الجهاز.");
    }
  }

  const [nick, setNick] = useState<string | null>(null);
  const [presenceOn, setPresenceOn] = useState(true);
  useEffect(() => {
    if (!me) return;
    void loadMessageState(me).then((st) => setPresenceOn(!st.global.hideActivity)).catch(() => undefined);
  }, [me]);
  async function togglePresence() {
    if (!me) return;
    const next = !presenceOn;
    setPresenceOn(next);
    await updateMessageState(me, (cur) => ({ ...cur, global: { ...cur.global, hideActivity: !next } })).catch(() => setPresenceOn(!next));
  }

  async function muteFor(ms: number | null) {
    await toggleMute(true);
    if (me) await supabase.from("muted_users").update({ muted_until: ms ? new Date(Date.now() + ms).toISOString() : null }).eq("muter_id", me).eq("muted_user_id", peerId);
    await patchPref({ muted: true, muteUntil: ms ? Date.now() + ms : undefined });
  }

  async function setRestricted(on: boolean) {
    await patchPref(on ? { restricted: true, hideActivity: true, hideTyping: true, readReceipts: false } : { restricted: false, hideActivity: false, hideTyping: false, readReceipts: true });
  }

  async function startGroup() {
    if (!me) return;
    try {
      const label = (typeof name === "string" && name) || "صاحبك";
      const sid = await createSquad({ name: `ونسة مع ${label}`, emoji: "💬", theme: "masri", max: 20 });
      await inviteToSquad(sid, me, [peerId as string]);
      router.push({ pathname: "/squad/[id]", params: { id: sid } });
    } catch (e) {
      designedAlert("تعذّر عمل الونسة الجماعية", friendlyError(e, ""));
    }
  }

  async function showPinned() {
    if (!me) return;
    setPinnedLoading(true);
    setPinnedOpen(true);
    const { data } = await supabase.from("direct_messages").select("id, body, media_type, created_at")
      .eq("pinned", true).is("deleted_at", null)
      .or(`and(sender_id.eq.${me},recipient_id.eq.${peerId}),and(sender_id.eq.${peerId},recipient_id.eq.${me})`)
      .order("pinned_at", { ascending: false }).limit(20);
    const gwPinned = await listDms(peerId as string, { limit: 200 });
    const extra = (gwPinned.data?.messages ?? []).filter((m) => m.pinned && !m.deleted_at).map((m) => ({ id: m.id, body: m.body, media_type: m.media_type, created_at: m.created_at })) as unknown as PinnedRow[];
    setPinnedRows([...extra, ...((data ?? []) as PinnedRow[])]);
    setPinnedLoading(false);
  }

  async function openShared(type: "media" | "links" | "files") {
    if (!me) return;
    setSharedType(type);
    setSharedLoading(true);
    try {
      const { data, error: queryError } = await supabase.from("direct_messages")
        .select("id, body, media_type, media_url, created_at")
        .or(`and(sender_id.eq.${me},recipient_id.eq.${peerId}),and(sender_id.eq.${peerId},recipient_id.eq.${me})`)
        .order("created_at", { ascending: false }).limit(500);
      if (queryError) throw queryError;
      const gwm = type === "links" ? await searchDms(peerId as string, "http", 200) : await mediaDms(peerId as string, 200);
      const seen = new Set((data ?? []).map((r) => r.id));
      const all = [...(gwm.data?.messages ?? []).filter((r) => !seen.has(r.id) && !r.deleted_at).map((r) => ({ id: r.id, body: r.body, media_type: r.media_type, media_url: r.media_url, created_at: r.created_at })), ...(data ?? [])];
      const rows = type === "files"
        ? all.filter((row) => row.media_type === "file")
        : type === "media"
          ? all.filter((row) => !!row.media_type && (/^(image|video|audio)/.test(row.media_type) || row.media_type === "sticker"))
          : all.filter((row) => /https?:\/\/[^\s]+/i.test(row.body ?? ""));
      setSharedRows(rows);
    } catch (e) {
      setSharedRows([]);
      designedAlert("تعذّر التحميل", friendlyError(e, "حصلت مشكلة في جلب المحتوى"));
    } finally {
      setSharedLoading(false);
    }
  }

  async function openSharedItem(row: (typeof sharedRows)[number]) {
    const raw = row.media_url ?? row.body?.match(/https?:\/\/[^\s]+/i)?.[0] ?? null;
    if (!raw) return;
    if (/^https?:\/\//i.test(raw)) {
      await Linking.openURL(raw);
      return;
    }
    const ref = parseMediaRef(raw);
    const { data, error: urlError } = await supabase.storage.from(ref.bucket).createSignedUrl(ref.path, 1800);
    if (urlError || !data?.signedUrl) {
      designedAlert("تعذّر فتح المرفق", urlError?.message ?? "الرابط المؤقت غير متاح");
      return;
    }
    await Linking.openURL(data.signedUrl);
  }

  async function toggleMute(next: boolean) {
    if (!me) return;
    setMuted(next);
    if (next) {
      const { error: err } = await supabase
        .from("muted_users")
        .insert({ muter_id: me, muted_user_id: peerId });
      if (err && !err.message.includes("duplicate")) {
        setMuted(false);
        designedAlert("تعذّر الكتم", err.message);
      } else {
        await supabase.from("muted_users").update({ muted_until: null }).eq("muter_id", me).eq("muted_user_id", peerId);
      }
    } else {
      await supabase.from("muted_users").delete().eq("muter_id", me).eq("muted_user_id", peerId);
    }
  }

  function block() {
    designedAlert("حظر الحساب", "هيتم منع الرسائل والتفاعل بينكم في الاتجاهين. متأكد؟", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "احظر",
        style: "destructive",
        onPress: async () => {
          if (!me) return;
          const { error: err } = await supabase.from("blocks").insert({ blocker_id: me, blocked_id: peerId });
          if (err) designedAlert("تعذّر الحظر", err.message);
          else router.back();
        },
      },
    ]);
  }

  function report() {
    designedAlert("الإبلاغ", "هنراجع البلاغ ونبلّغك بالنتيجة.", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "إبلاغ",
        style: "destructive",
        onPress: async () => {
          if (!me) return;
          const { error: err } = await supabase.from("content_reports").insert({
            reporter_id: me,
            reported_user_id: peerId,
            reason: "بلاغ من ركن الونسة",
          });
          showSnack(err ? "البلاغ ما اتبعتش، جرّب تاني" : "وصلنا بلاغك، شكرًا");
        },
      },
    ]);
  }

  return (
    <ScreenShell>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 50 }}>
        <View style={styles.topBar}>
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <Ionicons name="arrow-forward" size={24} color={colors.text} />
          </Pressable>
          <Text style={styles.title}>ركن الونسة</Text>
        </View>

        {!!error && <Text style={styles.error}>{error}</Text>}

        <Pressable style={[styles.profileCard, { paddingVertical: 12, justifyContent: "space-between" }]} onPress={() => router.push({ pathname: "/user/[id]", params: { id: peerId } })} accessibilityRole="button">
          <Text style={[styles.name, { fontSize: 15 }]}>عرض الملف الشخصي</Text>
          <Ionicons name="chevron-back" size={20} color={colors.goldText} />
        </Pressable>

        <View style={styles.hero}>
          <Pressable onPress={() => router.push({ pathname: "/user/[id]", params: { id: peerId } })} accessibilityRole="button" accessibilityLabel="عرض الملف الشخصي">
            <Avatar initial={((peer?.display_name || peer?.username || name || "؟").replace(/^@/, "")[0] ?? "؟")} color={colors.surface3} size={84} userId={peerId} />
          </Pressable>
          <View style={{ flex: 1, gap: 3 }}>
            <View style={styles.nameRow}>
              <Text style={styles.name} numberOfLines={1}>{(peer?.display_name && peer.display_name !== `@${peer.username}` ? peer.display_name : peer?.username) ?? name ?? "—"}</Text>
              {peer?.is_verified && <VerificationBadge tone={(peer.verification_tone as "yellow") ?? "yellow"} small />}
            </View>
            <Text style={styles.username}>@{peer?.username ?? "—"}</Text>
            {!!peer?.bio && <Text style={styles.bio} numberOfLines={2}>{peer.bio}</Text>}
          </View>
        </View>

        <View style={styles.quickRow}>
          <QuickAction icon="call-outline" label="مكالمة" onPress={() => router.push({ pathname: "/call/[id]", params: { id: peerId, name: name ?? "", mode: "audio" } })} />
          <QuickAction icon="videocam-outline" label="فيديو" onPress={() => router.push({ pathname: "/call/[id]", params: { id: peerId, name: name ?? "", mode: "video" } })} />
          <QuickAction icon={muted ? "notifications-off-outline" : "notifications-outline"} label={muted ? "مكتوم" : "كتم"} active={muted} onPress={() => void toggleMute(!muted)} />
          <QuickAction icon="pin-outline" label="المثبتة" onPress={() => void showPinned()} />
        </View>

        <View style={styles.statsRow}>
          <Stat label="رسالة" value={counts.messages} />
          <Stat label="مرفق" value={counts.media} />
          <Stat label="ملف" value={counts.files} />
        </View>

        <SectionTitle icon="camera" title="المحتوى" />
        <Row icon="images-outline" label="الوسائط المشتركة" onPress={() => void openShared("media")} />
        <Row icon="radio-button-on-outline" label={`حضوري: ${presenceOn ? "شغّال" : "مقفول"}`} onPress={() => void togglePresence()} />
        <Row icon="musical-notes-outline" label={`نغمة الرنين: ${RINGTONES.find((r) => r.key === preferences.ringtone)?.label ?? "نغمة ونس"}`} onPress={() => {
          const i = RINGTONES.findIndex((r) => r.key === (preferences.ringtone ?? "ring"));
          const next = RINGTONES[(i + 1) % RINGTONES.length];
          void patchPref({ ringtone: next.key });
          try { const pl = createAudioPlayer(next.src); pl.play(); setTimeout(() => { try { pl.remove(); } catch { /* */ } }, 3000); } catch { /* */ }
        }} />
        <Row icon="people-circle-outline" label="ونسة جماعية معاه (شلّة جديدة)" onPress={() => void startGroup()} />
        <Row icon="pin-outline" label="الرسائل المثبتة" onPress={() => void showPinned()} />
        <Row icon="link-outline" label="الروابط" onPress={() => void openShared("links")} />
        <Row icon="document-text-outline" label="الملفات" onPress={() => void openShared("files")} />

        <SectionTitle icon="sparkle" title="تخصيص الونسة" />
        <Row icon="pricetag-outline" label={preferences.nickname ? `اللقب: ${preferences.nickname}` : "لقب للطرف ده (عندك بس)"} onPress={() => setNick(preferences.nickname ?? "")} />
        <View style={{ flexDirection: "row-reverse", gap: 10, paddingVertical: 8, alignItems: "center" }}>
          <Text style={{ color: colors.muted, fontSize: 12 }}>تلوين</Text>
          {[null, ...Object.values(categoryColors)].map((c) => (
            <Pressable key={c ?? "none"} onPress={() => void patchPref({ tint: c ?? undefined })} accessibilityLabel={c ? `لون ${c}` : "بدون لون"} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c ?? colors.surface3, borderWidth: (preferences.tint ?? null) === c ? 3 : 1, borderColor: (preferences.tint ?? null) === c ? colors.text : colors.border }} />
          ))}
        </View>
        <Text style={{ color: colors.muted, fontSize: 12, textAlign: "right" }}>اكتم لمدة</Text>
        <View style={{ flexDirection: "row-reverse", gap: 8, flexWrap: "wrap" }}>
          {([["ساعة", 3600000], ["8 ساعات", 28800000], ["لحد ما أفتح", null]] as const).map(([l, ms]) => (
            <Pressable key={l} onPress={() => void muteFor(ms)} style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: "center", borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }} accessibilityRole="button">
              <Text style={{ color: colors.text, fontSize: 13 }}>{l}</Text>
            </Pressable>
          ))}
        </View>
        <PreferenceRow label="تقييد" hint="كلامه بيوصلك بدون ما يعرف إنك شفته أو نشط أو بتكتب" value={preferences.restricted ?? false} onChange={(v) => void setRestricted(v)} />

        <SectionTitle icon="lock" title="الخصوصية" />
        <PreferenceRow label="إخفاء حالة النشاط" hint="لن يعرف الطرف الآخر إن كنت نشطًا الآن" value={preferences.hideActivity ?? false} onChange={(value) => void setConversationPreference("hideActivity", value)} />
        <PreferenceRow label="إخفاء الكتابة" hint="لن يظهر أنك تكتب" value={preferences.hideTyping ?? false} onChange={(value) => void setConversationPreference("hideTyping", value)} />
        <PreferenceRow label="حفظ الصور تلقائيًا" hint="الصور الواردة من الونسة دي تتحفظ في معرض الهاتف" value={preferences.autoSaveMedia ?? false} onChange={(value) => void setConversationPreference("autoSaveMedia", value)} />
        <PreferenceRow label="إشعار القراءة" hint="عند الإيقاف سيظهر التسليم فقط" value={preferences.readReceipts ?? true} onChange={(value) => void setConversationPreference("readReceipts", value)} />

        <View style={styles.switchRow}>
          <Switch
            value={muted}
            onValueChange={toggleMute}
            trackColor={{ true: colors.gold, false: colors.surface3 }}
            thumbColor={colors.text}
          />
          <Text style={styles.switchLabel}>اكتم التنبيهات</Text>
        </View>

        <Row icon="notifications-off-outline" label="كتم هذه الونسة" onPress={() => toggleMute(!muted)} />
        <PreferenceRow label="قفل المحادثة بالبصمة" hint="بتحتاج تحقق الجهاز قبل فتح الرسائل" value={preferences.locked ?? false} onChange={(value) => void setConversationPreference("locked", value)} />
        <Row icon="flag-outline" label="بلّغ عن الحساب" onPress={report} danger />
        <Row icon="ban-outline" label="احظر الحساب" onPress={block} danger />
      </ScrollView>
      <Modal visible={pinnedOpen} transparent animationType="slide" onRequestClose={() => setPinnedOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setPinnedOpen(false)}>
          <Pressable style={[styles.sharedSheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.sharedTitle}>الرسائل المثبتة</Text>
            {pinnedLoading ? (
              <Text style={styles.sharedEmpty}>بنحمّل الرسائل…</Text>
            ) : pinnedRows.length === 0 ? (
              <Text style={styles.sharedEmpty}>مفيش رسائل مثبتة. اضغط مطولًا على أي رسالة واختار «تثبيت».</Text>
            ) : (
              <ScrollView>
                {pinnedRows.map((row) => (
                  <Pressable
                    key={row.id}
                    style={styles.pinnedRow}
                    onPress={() => {
                      setPinnedOpen(false);
                      router.back();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="افتح المحادثة عند الرسالة المثبتة"
                  >
                    <View style={styles.pinnedIcon}><Ionicons name="pin" size={14} color={colors.goldText} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pinnedBody} numberOfLines={2}>{row.body?.trim() || (row.media_type?.startsWith("image") ? "صورة" : row.media_type === "audio" ? "رسالة صوتية" : row.media_type?.startsWith("video") ? "فيديو" : "مرفق")}</Text>
                      <Text style={styles.sharedDate}>{new Date(row.created_at).toLocaleDateString("ar-EG-u-nu-latn")}</Text>
                    </View>
                    <Ionicons name="chevron-back" size={16} color={colors.muted} />
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>
      <Modal visible={nick !== null} transparent animationType="fade" onRequestClose={() => setNick(null)}>
        <Pressable style={[styles.modalBackdrop, { paddingBottom: lift }]} onPress={() => setNick(null)}>
          <Pressable style={[styles.sharedSheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.sharedTitle}>لقب للطرف ده</Text>
            <TextInput value={nick ?? ""} onChangeText={setNick} maxLength={30} placeholder="اكتب لقب (يظهر عندك بس)" placeholderTextColor={colors.muted} style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.border, color: colors.text, paddingHorizontal: 14, textAlign: "right" }} />
            <Pressable onPress={() => { void patchPref({ nickname: (nick ?? "").trim() || undefined }); setNick(null); }} style={{ minHeight: 48, marginTop: 12, borderRadius: 999, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" }} accessibilityRole="button">
              <Text style={{ color: colors.ink, fontFamily: "Cairo_700Bold" }}>حفظ</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <Modal visible={!!sharedType} transparent animationType="slide" onRequestClose={() => setSharedType(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setSharedType(null)}>
          <Pressable style={[styles.sharedSheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.sharedTitle}>{sharedType === "media" ? "الوسائط المشتركة" : sharedType === "files" ? "الملفات" : "الروابط"}</Text>
            {sharedLoading ? <Text style={styles.sharedEmpty}>بنحمّل المحتوى…</Text> : sharedRows.length === 0 ? <Text style={styles.sharedEmpty}>مفيش محتوى من النوع ده في المحادثة لحد دلوقتي.</Text> : (
              <ScrollView contentContainerStyle={sharedType === "media" ? styles.mediaGrid : undefined}>
                {sharedRows.map((item) => sharedType === "media" ? (
                  <Pressable
                    key={item.id}
                    style={styles.mediaTile}
                    onPress={() => void openSharedItem(item)}
                    accessibilityRole="button"
                    accessibilityLabel={item.media_type?.startsWith("video") ? "فتح فيديو" : item.media_type === "audio" ? "تشغيل رسالة صوتية" : "فتح صورة"}
                  >
                    {sharedThumbs[item.id] ? (
                      <Image source={{ uri: sharedThumbs[item.id] }} style={styles.mediaThumb} resizeMode="cover" />
                    ) : (
                      <View style={styles.mediaThumbEmpty}>
                        <Ionicons
                          name={item.media_type?.startsWith("video") ? "videocam-outline" : item.media_type === "audio" ? "mic-outline" : "image-outline"}
                          size={22}
                          color={colors.muted}
                        />
                      </View>
                    )}
                    {!!item.media_type?.startsWith("video") && <View style={styles.mediaPlay}><Ionicons name="play" size={13} color="#fff" /></View>}
                  </Pressable>
                ) : (
                  <Pressable key={item.id} style={styles.sharedItem} onPress={() => void openSharedItem(item)}>
                    <Text style={styles.sharedItemText} numberOfLines={2}>{item.body || item.media_type || "مرفق"}</Text>
                    <Text style={styles.sharedDate}>{new Date(item.created_at).toLocaleDateString("ar-EG-u-nu-latn")}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenShell>
  );
}

function QuickAction({ icon, label, onPress, active }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable
      style={[styles.quickBtn, active && styles.quickBtnActive]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={19} color={active ? colors.ink : colors.text} />
      <Text style={[styles.quickLabel, active && { color: colors.ink }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function PreferenceRow({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.preferenceRow}>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.gold, false: colors.surface3 }} thumbColor={colors.text} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.preferenceHint}>{hint}</Text>
      </View>
    </View>
  );
}

function Row({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable style={styles.row} onPress={onPress}>
      <DrawnIcon name={icon} size={20} color={danger ? colors.red : colors.text} />
      <Text style={[styles.rowLabel, danger && { color: colors.red }]}>{label}</Text>
      <Ionicons name="chevron-back" size={16} color={colors.muted} />
    </Pressable>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12 },
  title: { color: colors.text, fontSize: 20, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  profileCard: { flexDirection: "row-reverse", alignItems: "center", gap: 14, backgroundColor: colors.surface, borderRadius: 24, padding: 16, borderWidth: 1, borderColor: colors.border },
  hero: { flexDirection: "row-reverse", alignItems: "center", gap: 14, backgroundColor: colors.surface, borderRadius: 24, padding: 16, borderWidth: 1, borderColor: colors.border },
  quickRow: { flexDirection: "row-reverse", gap: 8 },
  quickBtn: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4, minHeight: 58, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  quickBtnActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  quickLabel: { color: colors.text, fontSize: 11, fontFamily: "Cairo_700Bold" },
  pinnedRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingVertical: 11, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  pinnedIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.goldSoft, alignItems: "center", justifyContent: "center" },
  pinnedBody: { color: colors.text, fontSize: 13.5, textAlign: "right", lineHeight: 19 },
  mediaGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6, paddingVertical: 4 },
  mediaTile: { width: "31%", aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: colors.surface2 },
  mediaThumb: { width: "100%", height: "100%" },
  mediaThumbEmpty: { flex: 1, alignItems: "center", justifyContent: "center" },
  mediaPlay: { position: "absolute", bottom: 6, left: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  nameRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  name: { color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  username: { color: colors.muted, fontSize: 12, textAlign: "right" },
  bio: { color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 4 },
  statsRow: { flexDirection: "row-reverse", gap: 10 },
  stat: { flex: 1, backgroundColor: colors.surface, borderRadius: 16, padding: 12, alignItems: "center", borderWidth: 1, borderColor: colors.border },
  statValue: { color: colors.goldText, fontSize: 18, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  statLabel: { color: colors.muted, fontSize: 11 },
  sectionTitle: { color: colors.goldText, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", marginTop: 4 },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border },
  rowLabel: { color: colors.text, fontSize: 14, flex: 1, textAlign: "right" },
  preferenceRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, padding: 13, borderWidth: 1, borderColor: colors.border },
  preferenceHint: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 2 },
  switchRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.surface, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border },
  switchLabel: { color: colors.text, fontSize: 14 },
  error: { color: colors.red, fontSize: 12, textAlign: "right" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  sharedSheet: { backgroundColor: colors.surface, maxHeight: "75%", minHeight: "35%", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: 28 },
  sharedTitle: { color: colors.text, fontSize: 18, fontWeight: "700", textAlign: "right", marginBottom: 12 },
  sharedEmpty: { color: colors.muted, textAlign: "center", paddingVertical: 32 },
  sharedItem: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingVertical: 13, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  sharedItemText: { color: colors.text, flex: 1, textAlign: "right" },
  sharedDate: { color: colors.muted, fontSize: 11, marginHorizontal: 10 },
})));
