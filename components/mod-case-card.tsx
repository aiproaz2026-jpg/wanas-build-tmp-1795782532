import { useMediaVersion } from "@/lib/media";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { publicMediaUrl } from "@/lib/media";
import { themedStyles } from "@/lib/theme-runtime";

export type ModCase = {
  id: string; kind: string; content_id: string; author_id: string; source: string; state: string; confidence: string | null;
  category: string | null; appeal_state: string; appeal_text: string | null; appealed_at: string | null; created_at: string;
};

const KIND: Record<string, string> = { post: "منشور", story: "لقطة", public_story: "كليب" };
const STATE: Record<string, string> = { hidden: "مخفي (من غير حظر)", banned: "مخفي + حظر", review: "حظر لحد المراجعة", skipped: "ما اتفحصش", restored: "اترجّع", upheld: "اتثبّت" };
const CAT: Record<string, string> = { explicit_sexual: "محتوى جنسي صريح", suggestive: "إيحاء", graphic_violence: "عنف صادم", text: "نص مسيء" };
const APPEAL: Record<string, string> = { pending: "فيه اعتراض", accepted: "الاعتراض اتقبل", rejected: "الاعتراض اترفض" };

type Preview = { media: { url: string; type: string }[]; text: string | null };

/** كارت حالة إشراف تلقائي للكونسول: معاينة مموّهة (لمسة تكشف) + استرجاع / تثبيت / رفع الحظر. */
export function ModCaseCard({ c, name, onChanged }: { c: ModCase; name: string; onChanged: () => void }) {
  useMediaVersion();
  const [pv, setPv] = useState<Preview | null>(null);
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void supabase.rpc("mod_case_preview", { p_case: c.id }).then(({ data }) => { if (alive && data) setPv(data as Preview); });
    return () => { alive = false; };
  }, [c.id]);
  const decide = useCallback(async (action: "restore" | "uphold" | "unban") => {
    setBusy(true);
    const { error } = await supabase.rpc("mod_decide", { p_case: c.id, p_action: action });
    setBusy(false);
    if (error) Alert.alert("مش تم", error.message); else onChanged();
  }, [c.id, onChanged]);
  const img = pv?.media.find((m) => m.type === "image");
  const open = c.state === "hidden" || c.state === "banned" || c.state === "review";
  return (
    <View style={s.card}>
      <Text style={s.title}>{KIND[c.kind] ?? c.kind} · {name}</Text>
      <Text style={s.meta}>
        {STATE[c.state] ?? c.state} · {CAT[c.category ?? ""] ?? c.category ?? "—"}{c.confidence ? ` · ثقة ${c.confidence === "high" ? "عالية" : c.confidence === "medium" ? "متوسطة" : "قليلة"}` : ""}
      </Text>
      {!!pv?.text && <Text style={s.body} numberOfLines={4}>{pv.text}</Text>}
      {!!img && (
        <Pressable onPress={() => setReveal((v) => !v)}>
          <Image source={{ uri: publicMediaUrl(img.url) ?? undefined }} style={s.img} blurRadius={reveal ? 0 : 40} resizeMode="cover" />
          {!reveal && <Text style={s.tapHint}>المحتوى مموّه. دوس عشان تكشفه</Text>}
        </Pressable>
      )}
      {!img && !!pv?.media.length && <Text style={s.meta}>فيديو ({pv.media.length})</Text>}
      {c.appeal_state !== "none" && (
        <Text style={s.appeal}>{APPEAL[c.appeal_state]}{c.appeal_text ? `: ${c.appeal_text}` : ""}</Text>
      )}
      {busy ? <ActivityIndicator color={colors.goldText} /> : (
        <View style={s.actions}>
          {(open || c.state === "skipped") && <Pressable style={s.btn} onPress={() => decide("restore")}><Text style={s.btnT}>رجّع المحتوى</Text></Pressable>}
          {open && <Pressable style={s.btn} onPress={() => decide("uphold")}><Text style={s.btnT}>ثبّت القرار</Text></Pressable>}
          {(c.state === "banned" || c.state === "review") && <Pressable style={s.btn} onPress={() => decide("unban")}><Text style={s.btnT}>ارفع الحظر</Text></Pressable>}
        </View>
      )}
    </View>
  );
}

const s = themedStyles(() => StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 24, padding: 14, gap: 8, borderWidth: 1, borderColor: colors.border },
  title: { color: colors.text, fontSize: 13.5, textAlign: "right", fontFamily: "Cairo_700Bold" },
  meta: { color: colors.muted, fontSize: 11, textAlign: "right" },
  body: { color: colors.text, fontSize: 12.5, textAlign: "right", lineHeight: 20 },
  img: { width: "100%", height: 180, borderRadius: 14, backgroundColor: colors.border },
  tapHint: { position: "absolute", alignSelf: "center", top: 80, color: "#fff", fontSize: 12, fontFamily: "Cairo_700Bold" },
  appeal: { color: colors.goldText, fontSize: 12, textAlign: "right" },
  actions: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
  btn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  btnT: { color: colors.text, fontSize: 11.5 },
}));
