import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { useRouter } from "expo-router";
import { Avatar } from "@/components/wanas-ui";
import { ReactionIcon } from "@/components/reaction-icon";
import { colors, reactions } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

type Item = { id: string; name: string; handle: string; reaction: string };

/** «مين تفاعل»: تبويب «الكل» + تبويب لكل نوع تفاعل بعدّاده، وكل صف فيه الشخص وتفاعله. */
export function WhoReactedSheet({ visible, postId, initial, onClose }: { visible: boolean; postId: string; initial?: string | null; onClose: () => void }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [tab, setTab] = useState<string>("all");

  useEffect(() => {
    if (!visible) return;
    let on = true;
    setItems(null);
    setTab(initial ?? "all");
    void (async () => {
      const { data } = await supabase.from("post_reactions").select("user_id, reaction").eq("post_id", postId).limit(500);
      const rows = (data ?? []) as { user_id: string; reaction: string }[];
      const ids = Array.from(new Set(rows.map((r) => r.user_id)));
      const { data: profs } = ids.length ? await supabase.from("profiles").select("id, username, display_name").in("id", ids) : { data: [] };
      const by = new Map(((profs ?? []) as { id: string; username: string; display_name: string | null }[]).map((p) => [p.id, p]));
      if (!on) return;
      setItems(rows.map((r) => {
        const p = by.get(r.user_id);
        return { id: r.user_id, name: p?.display_name ?? p?.username ?? "ونس", handle: p?.username ?? "", reaction: r.reaction };
      }));
    })();
    return () => { on = false; };
  }, [visible, postId, initial]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const i of items ?? []) m[i.reaction] = (m[i.reaction] ?? 0) + 1;
    return m;
  }, [items]);
  const tabs = reactions.filter((r) => counts[r.type]).sort((a, b) => counts[b.type] - counts[a.type]);
  const shown = (items ?? []).filter((i) => tab === "all" || i.reaction === tab);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.back} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.grab} />
          <Text style={styles.title}>التفاعلات</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.tabs}>
            <Pressable onPress={() => setTab("all")} style={[styles.tab, tab === "all" && styles.tabOn]}>
              <Text style={[styles.tabText, tab === "all" && { color: colors.ink }]}>الكل {items?.length ?? ""}</Text>
            </Pressable>
            {tabs.map((r) => (
              <Pressable key={r.type} onPress={() => setTab(r.type)} style={[styles.tab, tab === r.type && styles.tabOn]} accessibilityLabel={r.type}>
                <ReactionIcon type={r.type} size={20} />
                <Text style={[styles.tabText, tab === r.type && { color: colors.ink }]}>{counts[r.type]}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <FlatList
            style={{ maxHeight: 420 }}
            data={shown}
            keyExtractor={(i) => i.id}
            ListEmptyComponent={items === null ? <ActivityIndicator color={colors.gold} style={{ marginTop: 20 }} /> : <Text style={styles.empty}>مفيش تفاعلات لسه.</Text>}
            renderItem={({ item }) => (
              <Pressable style={styles.row} onPress={() => { onClose(); router.push({ pathname: "/user/[id]", params: { id: item.id } } as never); }}>
                <View>
                  <Avatar initial={item.name[0]} color={colors.surface3} size={44} userId={item.id} />
                  <View style={styles.badge}><ReactionIcon type={item.reaction} size={17} /></View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{item.name}</Text>
                  <Text style={styles.sub}>{item.reaction}</Text>
                </View>
              </Pressable>
            )}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    back: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 10, paddingBottom: 24, gap: 10 },
    grab: { width: 42, height: 5, borderRadius: 3, backgroundColor: colors.border, alignSelf: "center" },
    title: { color: colors.text, fontSize: 17, fontFamily: "Cairo_700Bold", textAlign: "right", paddingHorizontal: 20 },
    tabs: { flexDirection: "row-reverse", gap: 8, paddingHorizontal: 16 },
    tab: { flexDirection: "row-reverse", alignItems: "center", gap: 6, paddingHorizontal: 13, paddingVertical: 7, borderRadius: 18, backgroundColor: colors.surface2 },
    tabOn: { backgroundColor: colors.gold },
    tabText: { color: colors.text, fontSize: 12.5, fontFamily: "Cairo_700Bold" },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 9 },
    badge: { position: "absolute", right: -4, bottom: -4, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" },
    name: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", textAlign: "right" },
    sub: { color: colors.muted, fontSize: 11, textAlign: "right" },
    empty: { color: colors.muted, textAlign: "center", padding: 24 },
  }),
);
