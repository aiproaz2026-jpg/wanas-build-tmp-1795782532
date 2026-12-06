import { useMediaVersion } from "@/lib/media";
import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Image } from "@/components/fast-image";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { publicMediaUrl } from "@/lib/media";
import { HStrip } from "@/components/h-strip";
import { themedStyles } from "@/lib/theme-runtime";

type HL = { id: string; title: string; cover_url: string | null; first?: { media_url: string | null; media_type: string | null } | null };

/** «أبرز الونسات»: دواير على الملف الشخصي (غلاف + اسم). صاحب الحساب يضيف/يعدّل، والباقي يتفرّج. */
export function HighlightsStrip({ ownerId }: { ownerId?: string | null }) {
  useMediaVersion();
  const router = useRouter();
  const [items, setItems] = useState<HL[]>([]);
  const [mine, setMine] = useState(false);
  const [owner, setOwner] = useState<string | null>(ownerId ?? null);

  const load = useCallback(async () => {
    const me = (await supabase.auth.getUser()).data.user?.id ?? null;
    const o = ownerId ?? me;
    setOwner(o);
    setMine(!!o && o === me);
    if (!o) return;
    const { data } = await supabase
      .from("wanas_highlights")
      .select("id, title, cover_url, wanas_highlight_items(media_url, media_type)")
      .eq("owner_id", o)
      .order("sort")
      .order("created_at")
      .limit(20);
    setItems(((data ?? []) as unknown as (HL & { wanas_highlight_items?: HL["first"][] })[]).map((h) => ({ id: h.id, title: h.title, cover_url: h.cover_url, first: h.wanas_highlight_items?.[0] ?? null })));
  }, [ownerId]);

  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!mine && items.length === 0) return null;
  const nodes: React.ReactNode[] = [];
  if (mine) {
    nodes.push(
      <Pressable key="new" style={styles.item} onPress={() => router.push("/highlight/new" as never)} accessibilityLabel="أبرز ونسة جديدة">
        <View style={[styles.ring, { borderStyle: "dashed" }]}><Ionicons name="add" size={26} color={colors.goldText} /></View>
        <Text style={styles.name}>جديد</Text>
      </Pressable>,
    );
  }
  items.forEach((h) => {
    const cover = publicMediaUrl(h.cover_url) ?? (h.first?.media_type === "image" ? publicMediaUrl(h.first.media_url) : null);
    nodes.push(
      <Pressable key={h.id} style={styles.item} onPress={() => router.push({ pathname: "/highlight/[id]", params: { id: h.id } } as never)}>
        <View style={styles.ring}>
          {cover ? <Image source={{ uri: cover }} style={styles.img} resizeMode="cover" /> : <Text style={styles.initial}>{h.title[0]}</Text>}
        </View>
        <Text style={styles.name} numberOfLines={1}>{h.title}</Text>
      </Pressable>,
    );
  });
  return (
    <View style={{ marginTop: 14, gap: 6 }}>
      <Text style={styles.title}>أبرز الونسات</Text>
      <HStrip gap={14}>{nodes}</HStrip>
      {!owner && null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    title: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", textAlign: "right", paddingHorizontal: 16 },
    item: { alignItems: "center", gap: 5, width: 70 },
    ring: { width: 62, height: 62, borderRadius: 31, borderWidth: 2, borderColor: colors.goldText, alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: colors.surface },
    img: { width: 58, height: 58, borderRadius: 29 },
    initial: { color: colors.goldText, fontSize: 22, fontFamily: "Cairo_700Bold" },
    name: { color: colors.text, fontSize: 11.5, textAlign: "center" },
  }),
);
