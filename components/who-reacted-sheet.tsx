import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { useRouter } from "expo-router";
import { Avatar } from "@/components/wanas-ui";
import { ReactionIcon } from "@/components/reaction-icon";
import { colors, reactions } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const VERB: Record<string, string> = {
  "ونسّتني": "ونسّتني", "ورود": "ورود", "أثر فيّ": "أثر فيّ", "مبهر": "مبهر", "أحببته": "أحببته",
  "أدعمه": "أدعمه", "أبكاني": "أبكاني", "سخسخني": "سخسخني", "لا أوافقك الرأي": "مش موافق",
};

type Item = { id: string; name: string; handle: string; reaction: string };

/** «مين تفاعل»: تبويب «الكل» + تبويب لكل نوع تفاعل بعدّاده، وكل صف فيه الشخص وتفاعله. */
export function WhoReactedSheet({ visible, postId, initial, onClose, demoItems }: { visible: boolean; postId: string; initial?: string | null; onClose: () => void; demoItems?: Item[] }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<Item[] | null>(null);
  const [tab, setTab] = useState<string>("all");
  const [me, setMe] = useState<string | null>(null);
  const [following, setFollowing] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!visible) return;
    let on = true;
    setItems(null);
    setTab(initial ?? "all");
    if (demoItems) { setItems(demoItems); return () => { on = false; }; }
    void (async () => {
      const { data } = await supabase.from("post_reactions").select("user_id, reaction").eq("post_id", postId).limit(500);
      const rows = (data ?? []) as { user_id: string; reaction: string }[];
      const ids = Array.from(new Set(rows.map((r) => r.user_id)));
      const { data: profs } = ids.length ? await supabase.from("profiles").select("id, username, display_name").in("id", ids) : { data: [] };
      const by = new Map(((profs ?? []) as { id: string; username: string; display_name: string | null }[]).map((p) => [p.id, p]));
      const { data: au } = await supabase.auth.getUser();
      const uid = au.user?.id ?? null;
      if (uid && ids.length) {
        const { data: fl } = await supabase.from("follows").select("followed_id").eq("follower_id", uid).in("followed_id", ids);
        if (on) setFollowing(new Set(((fl ?? []) as { followed_id: string }[]).map((x) => x.followed_id)));
      }
      if (!on) return;
      setMe(uid);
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
  async function toggleFollow(id: string) {
    if (!me) return;
    const on = following.has(id);
    setFollowing((p) => { const n = new Set(p); if (on) n.delete(id); else n.add(id); return n; });
    try {
      if (on) await supabase.from("follows").delete().eq("follower_id", me).eq("followed_id", id);
      else {
        const { data: res } = await supabase.rpc("follow_user", { p_target: id });
        // حساب مقفول: بقى طلب معلّق مش متابعة فعلية
        if (res === "requested") setFollowing((p) => { const n = new Set(p); n.delete(id); return n; });
      }
    } catch {
      // رجّع الحالة لو الشبكة وقعت بدل ما الشكل يفضل غلط
      setFollowing((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; });
    }
  }
  const shown = (items ?? []).filter((i) => tab === "all" || i.reaction === tab);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.back} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 8) }]} onPress={() => undefined}>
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
                  <View style={styles.ring}><Avatar initial={item.name[0]} color={colors.surface3} size={44} userId={item.id} /></View>
                  <View style={styles.badge}><ReactionIcon type={item.reaction} size={17} /></View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{item.name}</Text>
                  <Text style={styles.sub}>{VERB[item.reaction] ?? item.reaction}</Text>
                </View>
                {(demoItems || (me && me !== item.id)) && (
                  <Pressable onPress={() => void toggleFollow(item.id)} style={[styles.follow, following.has(item.id) && { backgroundColor: colors.goldSoft, borderColor: colors.gold }]}>
                    <Text style={styles.followT}>{following.has(item.id) ? "بتتابعه" : "متابعة"}</Text>
                  </Pressable>
                )}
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
    badge: { position: "absolute", right: -4, bottom: -4, zIndex: 2, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" },
    ring: { padding: 2, borderRadius: 30, borderWidth: 2, borderColor: colors.gold },
    follow: { paddingHorizontal: 18, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
    followT: { color: colors.text, fontSize: 13, fontFamily: "Cairo_700Bold" },
    name: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", textAlign: "right" },
    sub: { color: colors.muted, fontSize: 11, textAlign: "right" },
    empty: { color: colors.muted, textAlign: "center", padding: 24 },
  }),
);
