import React, { useEffect, useState } from "react";
import { Modal, View, Text, StyleSheet, FlatList, ActivityIndicator } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { themedStyles } from "@/lib/theme-runtime";

export type Expiry = "none" | "24h" | "7d";
type Person = { id: string; name: string };

/** ISO expiry for a disappearing post, or null. */
export function expiryToIso(e: Expiry): string | null {
  if (e === "none") return null;
  return new Date(Date.now() + (e === "24h" ? 24 : 24 * 7) * 3600 * 1000).toISOString();
}

/** Save the chosen people after the post/story row exists. */
export async function saveAudienceMembers(table: "post_audience_members" | "story_audience_members", idCol: "post_id" | "story_id", rowId: string, userIds: string[]) {
  if (!userIds.length) return;
  await supabase.from(table).insert(userIds.map((u) => ({ [idCol]: rowId, user_id: u })) as never);
}

/** مين يشوف: اختيار ناس بعينهم + (اختياري) المنشور يختفي بعد 24 ساعة أو 7 أيام. */
export function AudiencePicker(props: {
  visible: boolean;
  onClose: () => void;
  selected: string[];
  onChange: (ids: string[]) => void;
  expiry?: Expiry;
  onExpiry?: (e: Expiry) => void;
  title?: string;
  accent?: string;
}) {
  const { visible, onClose, selected, onChange, expiry, onExpiry, title, accent } = props;
  const insets = useSafeAreaInsets();
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!visible) return;
    let off = false;
    setLoading(true);
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return;
      const { data: fr } = await supabase.from("friends").select("user_a, user_b").or(`user_a.eq.${uid},user_b.eq.${uid}`).limit(300);
      const ids = Array.from(new Set((fr ?? []).map((r) => (String(r.user_a) === uid ? String(r.user_b) : String(r.user_a)))));
      if (!ids.length) { if (!off) { setPeople([]); setLoading(false); } return; }
      const { data: pr } = await supabase.from("profiles").select("id, display_name, username").in("id", ids);
      if (!off) {
        setPeople((pr ?? []).map((p) => ({ id: p.id, name: p.display_name || p.username || "—" })));
        setLoading(false);
      }
    })().catch(() => {
      if (!off) setLoading(false);
    });
    return () => { off = true; };
  }, [visible]);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
          <Text style={styles.title}>{title ?? "ناس معيّنين بس"}</Text>
          {loading && <ActivityIndicator color={colors.goldText} />}
          {!loading && people.length === 0 && <Text style={styles.empty}>مفيش أصدقاء لسه تختار منهم.</Text>}
          <FlatList
            style={{ maxHeight: 320 }}
            data={people}
            keyExtractor={(p) => p.id}
            renderItem={({ item }) => {
              const on = selected.includes(item.id);
              return (
                <Pressable style={[styles.row, on && styles.rowOn, on && !!accent && { backgroundColor: accent, borderWidth: 2, borderColor: accent }]} onPress={() => toggle(item.id)}>
                  <Ionicons name={on ? "checkbox" : "square-outline"} size={20} color={on ? colors.ink : colors.text} />
                  <Text style={[styles.rowText, on && { color: colors.ink }]}>{item.name}</Text>
                </Pressable>
              );
            }}
          />
          {onExpiry && (
            <>
              <Text style={styles.label}>يختفي المنشور تلقائيًا؟</Text>
              <View style={styles.chips}>
                {([["none", "لا"], ["24h", "بعد 24 ساعة"], ["7d", "بعد 7 أيام"]] as const).map(([k, l]) => (
                  <Pressable key={k} style={[styles.chip, expiry === k && styles.rowOn]} onPress={() => onExpiry(k)}>
                    <Text style={[styles.rowText, { flex: 0 }, expiry === k && { color: colors.ink }]}>{l}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.hint}>بعد المدة محدش غيرك بيشوفه (بيفضل عندك).</Text>
            </>
          )}
          <Pressable style={[styles.done, !!accent && { backgroundColor: accent }]} onPress={onClose}>
            <Text style={styles.doneText}>تمام ({selected.length})</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface3, padding: 16, gap: 8, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  title: { color: colors.text, fontSize: 16, fontWeight: "700", textAlign: "right" },
  empty: { color: colors.muted, textAlign: "right" },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.surface, marginBottom: 6 },
  rowOn: { backgroundColor: colors.gold },
  rowText: { color: colors.text, fontSize: 13.5, flex: 1, textAlign: "right" },
  label: { color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 6 },
  chips: { flexDirection: "row-reverse", gap: 8, flexWrap: "wrap" },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.surface },
  hint: { color: colors.muted, fontSize: 11, textAlign: "right" },
  done: { backgroundColor: colors.gold, padding: 13, borderRadius: 12, alignItems: "center", marginTop: 6 },
  doneText: { color: colors.ink, fontWeight: "700" },
}));
