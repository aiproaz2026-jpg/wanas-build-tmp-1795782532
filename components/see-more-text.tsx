import React, { useState } from "react";
import { StyleProp, Text, TextStyle, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { copyText } from "@/lib/copy-text";
import { linkify } from "@/components/link-text";

/**
 * نص طويل بيظهر أول ٥ سطور بس + «عرض المزيد» (زي فيسبوك) وبيتفتح مكانه.
 * الضغط المطوّل على النص نفسه بينسخه (مع رسالة تأكيد).
 */
export function SeeMoreText({
  text,
  style,
  lines = 5,
  children,
  onLongPress,
}: {
  text: string;
  style?: StyleProp<TextStyle>;
  lines?: number;
  children?: React.ReactNode;
  onLongPress?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const guess = text.length > 220 || text.split("\n").length > lines;
  const [overflow, setOverflow] = useState(guess);
  return (
    <View>
      <Text
        style={style}
        numberOfLines={expanded ? undefined : lines}
        onTextLayout={(e) => {
          if (expanded) return;
          const n = e.nativeEvent.lines?.length ?? 0;
          if (n > lines) setOverflow(true);
        }}
        onLongPress={onLongPress ?? (() => void copyText(text))}
        suppressHighlighting
      >
        {children ?? linkify(text)}
      </Text>
      {overflow && !expanded && (
        <Pressable onPress={() => setExpanded(true)} hitSlop={8} accessibilityLabel="عرض المزيد">
          <Text style={{ color: colors.goldText, fontSize: 13, textAlign: "right", fontFamily: "Cairo_700Bold", marginTop: 2 }}>عرض المزيد</Text>
        </Pressable>
      )}
    </View>
  );
}
