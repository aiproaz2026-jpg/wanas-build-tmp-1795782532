import React, { memo } from "react";
import { SvgXml } from "react-native-svg";
import { FACE_ART, SYS_ART } from "@/lib/icon-art";

/** أيقونة مرسومة (وش مشاعر أو أيقونة نظام). بدل الإيموجي في الواجهة. */
export const AppIcon = memo(function AppIcon({ name, size = 24 }: { name: string; size?: number }) {
  const xml = FACE_ART[name] ?? SYS_ART[name];
  if (!xml) return null;
  return <SvgXml xml={xml} width={size} height={size} />;
});
export const hasAppIcon = (name: string) => !!(FACE_ART[name] ?? SYS_ART[name]);

import { Text, type TextProps, View } from "react-native";
import { EMOJI_ICON } from "@/lib/emoji-icon";

const EMO_RE = /(🇪🇬|🇸🇦|🇸🇾|[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2B50\u25B2\u2705\u2728\u26A1\u2665\u2726\u2727\u2715\u2709\u2702]\uFE0F?)/u;

/** إيموجي مرسوم: بيرسم الأيقونة بدل الإيموجي؛ لو مفيش مقابل بيرجع للحرف نفسه. */
export function EmojiIcon({ e, size = 18 }: { e: string; size?: number }) {
  const n = EMOJI_ICON[e] ?? EMOJI_ICON[e.replace(/\uFE0F/g, "")];
  if (!n) return <Text style={{ fontSize: size * 0.9 }}>{e}</Text>;
  return <AppIcon name={n} size={size} />;
}

/** نص بيستبدل أي إيموجي جواه بأيقونة مرسومة بنفس الحجم. استخدمه مكان Text. */
export function IText({ children, style, ...rest }: TextProps) {
  const flat = (Array.isArray(style) ? Object.assign({}, ...style.flat(3).filter(Boolean)) : style) as { fontSize?: number } | undefined;
  const size = Math.round((flat?.fontSize ?? 14) * 1.25);
  const render = (c: React.ReactNode, k: number): React.ReactNode => {
    if (typeof c !== "string" && typeof c !== "number") return c;
    return String(c).split(EMO_RE).map((part, i) =>
      i % 2 === 1 ? (
        <View key={`${k}-${i}`} style={{ width: size, height: size, marginHorizontal: 1 }}>
          <EmojiIcon e={part} size={size} />
        </View>
      ) : part,
    );
  };
  const kids = React.Children.toArray(children);
  return (
    <Text style={style} {...rest}>
      {kids.map((c, k) => render(c, k))}
    </Text>
  );
}
