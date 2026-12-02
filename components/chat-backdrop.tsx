import React from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Defs, Pattern, Rect } from "react-native-svg";
import type { ChatTheme } from "@/lib/chat-themes";

/**
 * خلفية المحادثة حسب الثيم: موجات ذهبية في الافتراضي، نقط في أورورا،
 * زخرفة زمردية في ثيم الزخرفة، ومسطّحة في الورقي/الجريء.
 * طبقة تزيين فقط: مش بتستقبل لمس ومش بتغيّر أي وظيفة.
 */
export function ChatBackdrop({ theme }: { theme: ChatTheme }) {
  if (theme.pattern === "none") return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: theme.bg }]} />;
  const ink = theme.dark ? theme.accent : theme.accent;
  const opacity = theme.pattern === "arabesque" ? 0.16 : 0.12;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: theme.bg }]}>
      <Svg width="100%" height="100%" viewBox="0 0 360 640" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <Pattern id="wanas-dots" width="26" height="26" patternUnits="userSpaceOnUse">
            <Circle cx="2" cy="2" r="1.4" fill={ink} opacity={opacity} />
          </Pattern>
          <Pattern id="wanas-arab" width="56" height="56" patternUnits="userSpaceOnUse">
            <Path d="M28 6 L50 28 L28 50 L6 28 Z" stroke={ink} strokeWidth="1" fill="none" opacity={opacity} />
            <Circle cx="28" cy="28" r="2" fill={ink} opacity={opacity} />
          </Pattern>
        </Defs>
        {theme.pattern === "waves" ? (
          <>
            <Path d="M-40 120 C 80 40, 200 200, 400 90" stroke={ink} strokeWidth="1.6" fill="none" opacity={opacity} />
            <Path d="M-40 168 C 90 92, 210 244, 400 138" stroke={ink} strokeWidth="1.2" fill="none" opacity={opacity * 0.8} />
            <Path d="M-40 470 C 90 400, 220 540, 400 440" stroke={ink} strokeWidth="1.6" fill="none" opacity={opacity} />
            <Path d="M-40 516 C 90 448, 220 588, 400 486" stroke={ink} strokeWidth="1.2" fill="none" opacity={opacity * 0.7} />
          </>
        ) : theme.pattern === "dots" ? (
          <Rect width="360" height="640" fill="url(#wanas-dots)" />
        ) : (
          <Rect width="360" height="640" fill="url(#wanas-arab)" />
        )}
      </Svg>
    </View>
  );
}
