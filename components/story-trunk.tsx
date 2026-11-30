import React from "react";
import { peekContentPref } from "@/lib/content-prefs";
import { View } from "react-native";
import Svg, { ClipPath, Defs, G, Image as SvgImage, Path, Rect, Text as SvgText } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/constants/wanas";

/**
 * شكل القصة (قرار المستخدم): جذع بحلقات مقسّمة — عدد القطع = عدد قصص الشخص،
 * الرمادي اللي اتشاف والدهبي لسه جديد، وورقة خضرا صغيرة على اللي عنده قصة جديدة.
 * بدون مكتبات جديدة (react-native-svg موجودة).
 */
const OUTER = "M50 3C70 1 92 12 96 36 100 62 95 92 74 108 60 118 36 118 24 108 6 94 0 62 4 36 8 14 30 5 50 3Z";
const MID = "M50 16C65 15 82 24 84 41 87 62 83 85 67 96 56 104 39 104 31 96 17 85 14 62 16 43 18 28 35 17 50 16Z";
const PERIM = 333;
const GREY = "#5a5a64";

export const CLOSE_TAN = "#C19A6B"; // لبني: لون حلقة قصص الدائرة القريبة

export function StoryTrunk({ size = 62, uri, initial, count = 0, seenCount = 0, plus, icon, id, closeFriends, ringColor }: {
  closeFriends?: boolean; ringColor?: string; size?: number; uri?: string | null; initial?: string; count?: number; seenCount?: number; plus?: boolean; icon?: "mic" | "play"; id: string;
}) {
  const h = Math.round(size * 1.2);
  const cid = `trunk-${id}`;
  const ring = ringColor ?? (closeFriends ? CLOSE_TAN : colors.gold);
  const hasNew = count > 0 && seenCount < count;
  const TINTS = ["#5B6FD6", "#7B45B8", "#2E9C94", "#D9776A", "#C98B2B", "#4F8F5B"];
  const tint = TINTS[Array.from(id).reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];
  const gap = count > 1 ? 7 : 0;
  const segLen = count > 0 ? PERIM / count - gap : PERIM;
  return (
    <View style={{ width: size, height: h }}>
      <Svg width={size} height={h} viewBox="0 0 100 120">
        <Defs><ClipPath id={cid}><Path d={MID} /></ClipPath></Defs>
        <Path d={OUTER} fill={colors.surface} />
        {count === 0 && <Path d={OUTER} fill="none" stroke={ring} strokeWidth={3.4} />}
        {Array.from({ length: count }).map((_, k) => (
          <Path
            key={k}
            d={OUTER}
            fill="none"
            stroke={k < seenCount ? GREY : ring}
            strokeOpacity={k < seenCount ? 0.95 : 1}
            strokeWidth={k < seenCount ? 3.2 : 3.6}
            strokeLinecap="round"
            strokeDasharray={count === 1 ? undefined : [segLen, PERIM - segLen]}
            strokeDashoffset={-(k * PERIM / count)}
          />
        ))}
        <Rect x="0" y="0" width="100" height="120" fill={!uri && !icon && initial ? tint : colors.surface3} clipPath={`url(#${cid})`} />
        {!!uri && <SvgImage x="0" y="0" width="100" height="120" href={{ uri }} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${cid})`} />}
        {!uri && !icon && !!initial && <SvgText x="50" y="76" fontSize="38" fontWeight="bold" fill="#fff" textAnchor="middle">{initial}</SvgText>}
        <Path d={MID} fill="none" stroke={colors.gold} strokeWidth={1} opacity={0.35} />
        {hasNew && (
          <G transform="translate(70 -4) rotate(25)">
            <Path d="M0 14C0 4 8 -2 20 -2 20 8 12 16 0 14Z" fill="#6BCB77" />
            <Path d="M1 13L16 2" stroke="#2f7a3a" strokeWidth={1.2} fill="none" />
          </G>
        )}
      </Svg>
      {!uri && !!icon && (
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={icon} size={Math.round(size * 0.36)} color={colors.goldText} />
        </View>
      )}
      {plus && (
        <View style={{ position: "absolute", right: -2, bottom: 6, width: Math.round(size * 0.4), height: Math.round(size * 0.4), borderRadius: 20, backgroundColor: colors.gold, borderWidth: 2.5, borderColor: colors.background, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="add" size={Math.round(size * 0.3)} color={colors.ink} />
        </View>
      )}
    </View>
  );
}

type Row = { id: string; user_id: string; audience?: string | null; media_type?: string | null; media_url?: string | null; profiles?: { username?: string | null; display_name?: string | null } | null };

/** يجمّع القصص حسب الشخص: أحدث قصة للصورة، وعدد القصص، وكام اتشاف. */
export function groupStories<T extends Row>(rows: T[], seen: Set<string>, me: string | null) {
  const map = new Map<string, { head: T; count: number; seenCount: number; items: T[] }>();
  for (const r of rows) {
    const g = map.get(r.user_id);
    if (!g) map.set(r.user_id, { head: r, count: 1, seenCount: seen.has(r.id) ? 1 : 0, items: [r] });
    else { g.items.push(r); g.count += 1; if (seen.has(r.id)) g.seenCount += 1; }
  }
  const all = Array.from(map.values()).map((g) => ({ ...g, items: [...g.items].reverse() })); // الأقدم الأول
  // قصتي الأول، وبعدين اللي فيه جديد قبل اللي اتشاف
  return all.sort((a, b) => {
    const am = a.head.user_id === me ? 0 : 1, bm = b.head.user_id === me ? 0 : 1;
    if (am !== bm) return am - bm;
    const an = a.seenCount < a.count ? 0 : 1, bn = b.seenCount < b.count ? 0 : 1;
    if (an !== bn) return an - bn;
    // «أكتر القصص»: لو مفعّلة، اللي عنده قصص أكتر الأول
    if (peekContentPref("posts", "topStories", false)) return b.count - a.count;
    return 0;
  });
}
