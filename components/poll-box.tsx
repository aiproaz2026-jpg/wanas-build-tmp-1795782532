import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

const NONE = new Set<string>();
type Poll = { options: string[]; counts: number[]; mine: number | null };

/** استطلاع رأي تحت المنشور: لو مفيش استطلاع مش بيظهر حاجة. */
export function PollBox({ postId }: { postId: string }) {
  const [poll, setPoll] = useState<Poll | null>(null);
  const load = useCallback(async () => {
    if (NONE.has(postId)) return;
    const { data } = await (supabase.rpc as unknown as (n: string, a: object) => Promise<{ data: Poll | null }>)("get_poll", { p_post: postId });
    if (!data) NONE.add(postId);
    setPoll(data ?? null);
  }, [postId]);
  useEffect(() => { void load(); }, [load]);
  if (!poll) return null;
  const total = poll.counts.reduce((a, b) => a + Number(b), 0);
  const vote = async (i: number) => {
    setPoll({ ...poll, mine: i });
    await (supabase.rpc as unknown as (n: string, a: object) => Promise<unknown>)("vote_poll", { p_post: postId, p_option: i });
    void load();
  };
  return (
    <View style={s.box}>
      {poll.options.map((o, i) => {
        const c = Number(poll.counts[i] ?? 0);
        const pct = total ? Math.round((c / total) * 100) : 0;
        const mine = poll.mine === i;
        return (
          <Pressable key={i} onPress={() => void vote(i)} style={[s.opt, mine && s.optMine]} accessibilityRole="button">
            {poll.mine !== null && <View style={[s.fill, { width: `${pct}%` }]} />}
            <Text style={s.tx}>{o}</Text>
            {poll.mine !== null && <Text style={s.pct}>{pct}%</Text>}
          </Pressable>
        );
      })}
      <Text style={s.meta}>{total} صوت</Text>
    </View>
  );
}
const s = themedStyles(() => StyleSheet.create({
  box: { gap: 8, marginTop: 8 },
  opt: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, overflow: "hidden", backgroundColor: colors.surface2 },
  optMine: { borderColor: colors.goldText },
  fill: { position: "absolute", right: 0, top: 0, bottom: 0, backgroundColor: colors.gold, opacity: 0.25 },
  tx: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold" },
  pct: { color: colors.muted, fontSize: 12 },
  meta: { color: colors.muted, fontSize: 11.5, textAlign: "right" },
}));
