import { usePullRefresh } from "@/lib/pull-refresh";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, TextInput, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenShell, Avatar } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { myId } from "@/lib/social";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

type Person = { id: string; username: string | null; display_name: string | null };
const TITLES = { followers: "المتابعون", following: "يتابع", friends: "الأصدقاء" } as const;

/** قائمة (متابعون / يتابع / أصدقاء) مع بحث بالاسم — بتتفتح من الأرقام في الملف الشخصي. */
export default function PeopleList() {
  useThemeContext();
  const router = useRouter();
  const { kind = "followers", userId } = useLocalSearchParams<{ kind?: keyof typeof TITLES; userId?: string }>();
  const [rows, setRows] = useState<Person[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const pull = usePullRefresh(() => { setTick((t) => t + 1); return new Promise((r) => setTimeout(r, 900)); });

  useEffect(() => {
    (async () => {
      const uid = userId || (await myId());
      if (!uid) return setLoading(false);
      let ids: string[] = [];
      if (kind === "friends") {
        const { data } = await supabase.from("friends").select("user_a, user_b").or(`user_a.eq.${uid},user_b.eq.${uid}`).limit(500);
        ids = (data ?? []).map((r: { user_a: string; user_b: string }) => (r.user_a === uid ? r.user_b : r.user_a));
      } else if (kind === "followers") {
        const { data } = await supabase.from("follows").select("follower_id").eq("followed_id", uid).limit(500);
        ids = (data ?? []).map((r: { follower_id: string }) => r.follower_id);
      } else {
        const { data } = await supabase.from("follows").select("followed_id").eq("follower_id", uid).limit(500);
        ids = (data ?? []).map((r: { followed_id: string }) => r.followed_id);
      }
      if (ids.length) {
        const { data: p } = await supabase.from("profiles").select("id, username, display_name").in("id", ids);
        setRows((p ?? []) as Person[]);
      }
      setLoading(false);
    })();
  }, [kind, userId, tick]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? rows.filter((r) => `${r.display_name ?? ""} ${r.username ?? ""}`.toLowerCase().includes(t)) : rows;
  }, [rows, q]);

  return (
    <ScreenShell>
      <Text style={styles.title}>{TITLES[kind] ?? "القائمة"} · {rows.length}</Text>
      <TextInput value={q} onChangeText={setQ} placeholder="ابحث بالاسم" placeholderTextColor={colors.muted} style={styles.search} />
      {loading ? <ActivityIndicator color={colors.gold} /> : (
        <FlatList
          {...pull}
          data={shown}
          keyExtractor={(i) => i.id}
          ListEmptyComponent={<Text style={styles.empty}>{q ? "مفيش نتايج" : "لسه فاضية"}</Text>}
          renderItem={({ item }) => (
            <Pressable style={styles.row} onPress={() => router.push({ pathname: "/user/[id]", params: { id: item.id } })} accessibilityRole="button">
              <Avatar initial={(item.display_name ?? item.username ?? "؟")[0]} color={colors.surface3} size={44} userId={item.id} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.display_name ?? item.username}</Text>
                {!!item.username && <Text style={styles.user}>@{item.username}</Text>}
              </View>
            </Pressable>
          )}
        />
      )}
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    title: { color: colors.text, fontSize: 22, fontFamily: "Cairo_700Bold", textAlign: "right", marginBottom: 8 },
    search: { minHeight: 48, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, paddingHorizontal: 18, textAlign: "right", marginBottom: 8 },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, minHeight: 60, paddingVertical: 6 },
    name: { color: colors.text, fontSize: 15, fontFamily: "Cairo_600SemiBold", textAlign: "right" },
    user: { color: colors.muted, fontSize: 12, textAlign: "right" },
    empty: { color: colors.muted, textAlign: "center", marginTop: 24 },
  }),
);
