import React, { useEffect, useState } from "react";
import { ActivityIndicator, Modal, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "@/components/sound-pressable";
import { Avatar } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { excludeTestAccounts } from "@/lib/ranking";

export type TaggedPerson = { id: string; username: string; name?: string | null; avatar?: string | null };

/**
 * شيب الوسم اللي بيظهر أسفل الصورة/الفيديو في المنشور (مش دبوس على الوش).
 * الضغط عليه بيفتح كارت الحساب.
 */
export function TagChip({ person, onPress, extra }: { person: TaggedPerson; onPress: () => void; extra?: number }) {
  return (
    <Pressable style={styles.chip} onPress={onPress} accessibilityRole="button" accessibilityLabel={`وسم ${person.name || person.username}`}>
      <View style={styles.chipAv}>
        {person.avatar ? <Avatar initial={(person.name || person.username).slice(0, 1)} color={colors.surface3} userId={person.id} uri={person.avatar} size={22} /> : <Text style={styles.chipAvText}>{(person.name || person.username).slice(0, 1)}</Text>}
      </View>
      <Text style={styles.chipName} numberOfLines={1}>{person.name || person.username}</Text>
      {!!extra && extra > 0 && <Text style={styles.chipMore}>{`+${extra}`}</Text>}
      <Ionicons name="chevron-back" size={13} color="rgba(255,255,255,0.85)" />
    </Pressable>
  );
}

/**
 * كارت الحساب اللي بيطلع لما تدوس على الشيب: صورة، اسم، يوزرنيم، متابعة/رسالة،
 * عدادات، وسطر «عرض البروفايل كامل» اللي بيفتح صفحة الحساب الموجودة في التطبيق زي ما هي.
 */
export function AccountCard({
  person,
  visible,
  onClose,
  onOpenProfile,
}: {
  person: TaggedPerson | null;
  visible: boolean;
  onClose: () => void;
  onOpenProfile: (id: string) => void;
}) {
  const [stats, setStats] = useState<{ posts: number; followers: number; following: number } | null>(null);
  const [following, setFollowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [meId, setMeId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !person) return;
    let alive = true;
    void (async () => {
      const [{ count: posts }, { count: followers }, { count: followingCount }, { data: me }] = await Promise.all([
        supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", person.id).is("deleted_at", null),
        supabase.from("follows").select("follower_id", { count: "exact", head: true }).eq("followed_id", person.id),
        supabase.from("follows").select("followed_id", { count: "exact", head: true }).eq("follower_id", person.id),
        supabase.auth.getUser(),
      ]);
      const uid = me.user?.id;
      if (alive) setMeId(uid ?? null);
      let isFollowing = false;
      if (uid && uid !== person.id) {
        const { data: f } = await supabase.from("follows").select("follower_id").eq("follower_id", uid).eq("followed_id", person.id).maybeSingle();
        isFollowing = !!f;
      }
      if (!alive) return;
      setStats({ posts: posts ?? 0, followers: followers ?? 0, following: followingCount ?? 0 });
      setFollowing(isFollowing);
    })();
    return () => { alive = false; };
  }, [visible, person]);

  if (!person) return null;

  const toggleFollow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { data: me } = await supabase.auth.getUser();
      const uid = me.user?.id;
      if (!uid) return;
      if (following) { const { error } = await supabase.from("follows").delete().eq("follower_id", uid).eq("followed_id", person.id); if (error) return; }
      else { const { error } = await supabase.from("follows").insert({ follower_id: uid, followed_id: person.id }); if (error) return; }
      setFollowing((v) => !v);
      setStats((s) => (s ? { ...s, followers: Math.max(0, s.followers + (following ? -1 : 1)) } : s));
    } catch { /* الشبكة */ } finally { setBusy(false); }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => onOpenProfile(person.id)}>
          <View style={styles.cardHead}>
            {person.avatar ? <Avatar initial={(person.name || person.username).slice(0, 1)} color="#2b2b36" userId={person.id} uri={person.avatar} size={64} /> : <View style={styles.cardAv}><Text style={styles.cardAvText}>{(person.name || person.username).slice(0, 1)}</Text></View>}
            <View style={{ flex: 1, alignItems: "flex-end" }}>
              <Text style={styles.cardName} numberOfLines={1}>{person.name || person.username}</Text>
              <Text style={styles.cardUser} numberOfLines={1}>{`@${person.username}`}</Text>
            </View>
          </View>
          {meId !== person.id && (
          <View style={styles.cardBtns}>
            <Pressable style={[styles.followBtn, following && styles.followingBtn]} onPress={toggleFollow} disabled={busy}>
              {busy ? <ActivityIndicator size="small" color={following ? colors.text : colors.ink} /> : <Text style={[styles.followText, following && { color: colors.text }]}>{following ? "متابَع" : "متابعة"}</Text>}
            </Pressable>
            <Pressable style={styles.msgBtn} onPress={() => onOpenProfile(person.id)}>
              <Text style={styles.msgText}>رسالة</Text>
            </Pressable>
          </View>
          )}
          <View style={styles.statsRow}>
            <Stat label="منشور" value={stats?.posts} />
            <Stat label="متابع" value={stats?.followers} />
            <Stat label="يتابع" value={stats?.following} />
          </View>
          <View style={styles.divider} />
          <Pressable style={styles.profileRow} onPress={() => onOpenProfile(person.id)} accessibilityRole="button">
            <Ionicons name="arrow-up-outline" size={16} color={colors.goldText} style={{ transform: [{ rotate: "45deg" }] }} />
            <View style={{ flex: 1, alignItems: "flex-end" }}>
              <Text style={styles.profileTitle}>عرض البروفايل كامل</Text>
              <Text style={styles.profileSub}>منشوراتها ومتابعينها وكل حاجة عنها</Text>
            </View>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value?: number }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statNum}>{value == null ? "—" : String(value)}</Text>
      <Text style={styles.statLab}>{label}</Text>
    </View>
  );
}

/** ورقة اختيار الناس للوسم: بحث + اختيار متعدد، بترجّع المختارين. */
export function TagPeopleSheet({
  visible,
  onClose,
  onDone,
  already = [],
}: {
  visible: boolean;
  onClose: () => void;
  onDone: (people: TaggedPerson[]) => void;
  already?: string[];
}) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<TaggedPerson[]>([]);
  const [picked, setPicked] = useState<TaggedPerson[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setPicked([]);
    setQ("");
  }, [visible]);

  // الأهل بيبعتوا مصفوفة جديدة كل render => بنقارن نصها بدل المرجع عشان مفيش بحث معاد كل رندر
  const alreadyKey = (already ?? []).join(",");
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setLoading(true);
    const t = setTimeout(async () => {
      const term = q.trim();
      let query = excludeTestAccounts(supabase.from("profiles").select("id, username, display_name, avatar_url")).limit(30);
      const esc = term.replace(/[%_,()\\"]/g, "");
      if (esc) query = query.or(`username.ilike.%${esc}%,display_name.ilike.%${esc}%`);
      const { data } = await query;
      if (!alive) return;
      // اللي ضابط «مين يقدر يوسمني» مش بيظهر لو مش مسموحلك
      let allowed: Set<string> | null = null;
      const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
      if (ids.length) {
        const { data: ok } = await supabase.rpc("taggable_ids", { p_ids: ids });
        if (Array.isArray(ok)) allowed = new Set(ok as string[]);
      }
      if (!alive) return;
      setRows(((data ?? []) as { id: string; username: string; display_name: string | null; avatar_url: string | null }[])
        .filter((r) => !allowed || allowed.has(r.id))
        .filter((r) => !already.includes(r.id))
        .map((r) => ({ id: r.id, username: r.username, name: r.display_name, avatar: r.avatar_url })));
      setLoading(false);
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q, visible, alreadyKey]);

  const toggle = (p: TaggedPerson) => setPicked((prev) => (prev.some((x) => x.id === p.id) ? prev.filter((x) => x.id !== p.id) : [...prev, p]));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetBackdrop}>
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>وسم أشخاص على العنصر ده</Text>
            <Pressable onPress={onClose} hitSlop={10}><Ionicons name="close" size={20} color={colors.text} /></Pressable>
          </View>
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="ابحث بالاسم أو اليوزرنيم"
            placeholderTextColor={colors.muted}
            style={styles.search}
            textAlign="right"
          />
          <View style={{ maxHeight: 320 }}>
            {loading && <ActivityIndicator color={colors.goldText} style={{ marginVertical: 16 }} />}
            {!loading && rows.length === 0 && <Text style={styles.empty}>مفيش نتايج</Text>}
            {rows.map((r) => {
              const on = picked.some((x) => x.id === r.id);
              return (
                <Pressable key={r.id} style={[styles.personRow, on && styles.personRowOn]} onPress={() => toggle(r)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                  {r.avatar ? <Avatar initial={(r.name || r.username).slice(0, 1)} color={colors.surface3} userId={r.id} uri={r.avatar} size={34} /> : <View style={styles.rowAv}><Text style={styles.rowAvText}>{(r.name || r.username).slice(0, 1)}</Text></View>}
                  <View style={{ flex: 1, alignItems: "flex-end" }}>
                    <Text style={styles.personName} numberOfLines={1}>{r.name || r.username}</Text>
                    <Text style={styles.personUser} numberOfLines={1}>{`@${r.username}`}</Text>
                  </View>
                  <Ionicons name={on ? "checkmark-circle" : "ellipse-outline"} size={20} color={on ? colors.goldText : colors.muted} />
                </Pressable>
              );
            })}
          </View>
          <Pressable style={[styles.doneBtn, !picked.length && { opacity: 0.5 }]} disabled={!picked.length} onPress={() => { onDone(picked); onClose(); }}>
            <Text style={styles.doneText}>{picked.length ? `وسم ${picked.length}` : "اختار حد الأول"}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: "rgba(18,18,24,0.86)", borderRadius: 21, paddingHorizontal: 10, paddingVertical: 5, maxWidth: 200 },
  chipAv: { width: 22, height: 22, borderRadius: 11, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: "#2b2b36" },
  chipAvText: { color: "#fff", fontSize: 11, fontFamily: "Cairo_700Bold" },
  chipName: { color: "#fff", fontSize: 12.5, fontFamily: "Cairo_700Bold", maxWidth: 110 },
  chipMore: { color: colors.gold, fontSize: 11.5, fontFamily: "Cairo_700Bold" },
  backdrop: { flex: 1, backgroundColor: "rgba(6,6,10,0.62)", justifyContent: "center", paddingHorizontal: 22 },
  card: { backgroundColor: "#1c1c24", borderRadius: 26, padding: 18, gap: 14 },
  cardHead: { flexDirection: "row-reverse", alignItems: "center", gap: 12 },
  cardAv: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#2b2b36", alignItems: "center", justifyContent: "center" },
  cardAvText: { color: "#fff", fontSize: 24, fontFamily: "Cairo_700Bold" },
  cardName: { color: "#fff", fontSize: 18, fontFamily: "Cairo_700Bold" },
  cardUser: { color: "#a6a6b4", fontSize: 12.5 },
  cardBtns: { flexDirection: "row-reverse", gap: 10 },
  followBtn: { flex: 1, minHeight: 44, borderRadius: 20, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  followingBtn: { backgroundColor: "#2f2f3a" },
  followText: { color: colors.ink, fontSize: 14, fontFamily: "Cairo_700Bold" },
  msgBtn: { flex: 1, minHeight: 44, borderRadius: 20, backgroundColor: "#2f2f3a", alignItems: "center", justifyContent: "center" },
  msgText: { color: "#f2f2f6", fontSize: 14, fontFamily: "Cairo_700Bold" },
  statsRow: { flexDirection: "row-reverse", justifyContent: "space-around" },
  stat: { alignItems: "center", gap: 2 },
  statNum: { color: "#fff", fontSize: 15.5, fontFamily: "Cairo_700Bold" },
  statLab: { color: "#9a9aa8", fontSize: 11 },
  divider: { height: 1, backgroundColor: "#33333e" },
  profileRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, minHeight: 44 },
  profileTitle: { color: colors.goldText, fontSize: 14, fontFamily: "Cairo_700Bold" },
  profileSub: { color: "#8f8f9d", fontSize: 11 },
  sheetBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 18, gap: 12, paddingBottom: 28 },
  sheetHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  sheetTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold" },
  search: { minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 12, color: colors.text, fontSize: 14 },
  empty: { color: colors.muted, fontSize: 13, textAlign: "center", marginVertical: 18 },
  personRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingVertical: 9, paddingHorizontal: 8, borderRadius: 12 },
  personRowOn: { backgroundColor: colors.surface },
  rowAv: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surface3, alignItems: "center", justifyContent: "center" },
  rowAvText: { color: colors.text, fontSize: 13, fontFamily: "Cairo_700Bold" },
  personName: { color: colors.text, fontSize: 13.5, fontFamily: "Cairo_700Bold" },
  personUser: { color: colors.muted, fontSize: 11.5 },
  doneBtn: { minHeight: 48, borderRadius: 22, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  doneText: { color: colors.ink, fontSize: 15, fontFamily: "Cairo_700Bold" },
});
