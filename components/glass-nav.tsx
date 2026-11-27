import React from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import * as Haptics from "expo-haptics";
import { colors } from "@/constants/wanas";
import { GoldFill } from "@/components/gold-fill";
import { ON_GOLD, shadow } from "@/lib/design";
import { playUiSound } from "@/lib/ui-sounds";
import { themedStyles } from "@/lib/theme-runtime";

type Icon = React.ComponentProps<typeof Ionicons>["name"];
const LABELS: Record<string, string> = { index: "الرئيسية", video: "فيديو", councils: "المجالس", messages: "الونسة", profile: "الملف" };
const label = (n: string) => LABELS[n] ?? n;
const ICONS: Record<string, [Icon, Icon]> = {
  index: ["home-outline", "home"],
  video: ["play-circle-outline", "play-circle"],
  councils: ["mic-outline", "mic"],
  messages: ["chatbubble-ellipses-outline", "chatbubble-ellipses"],
  profile: ["person-outline", "person"],
};

/**
 * شريط تنقّل زجاجي عايم (كبسولة) بنفس التبويبات الحالية بالظبط (نفس الترتيب والأسماء). غير متوصّل لسه:
 * هيتفعّل في app/(tabs)/_layout.tsx بـ tabBar={(p) => <GlassNav {...p} />} لو المستخدم اختار تصميم v3.
 * الشاشات لازم تسيب padding سفلي ≈ 96.
 */
export function GlassNav({ state, navigation, }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const routes = state.routes.filter((r) => ICONS[r.name]);
  const items = routes.map((r) => ({ key: r.key, route: r }));
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 10) + 6 }]}>
      <View style={styles.bar}>
        {items.map((it) => {
          const r = it.route;
          const focused = state.routes[state.index]?.key === r.key;
          const [off, on] = ICONS[r.name];
          return (
            <Pressable
              key={r.key}
              style={styles.item}
              accessibilityRole="button"
              accessibilityState={{ selected: focused }}
              onPress={() => {
                playUiSound("nav");
                if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => undefined);
                const e = navigation.emit({ type: "tabPress", target: r.key, canPreventDefault: true });
                if (!focused && !e.defaultPrevented) navigation.navigate(r.name, r.params);
              }}
            >
              <View style={[styles.pill, focused && styles.pillOn]}>
                <Ionicons name={focused ? on : off} size={24} color={focused ? colors.goldText : colors.muted} />
                <Text style={[styles.label, focused && { color: colors.goldText }]} numberOfLines={1}>{label(r.name)}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    wrap: { position: "absolute", left: 14, right: 14 },
    bar: { height: 64, borderRadius: 32, flexDirection: "row-reverse", alignItems: "center", paddingHorizontal: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, opacity: 0.97, ...shadow.float },
    item: { flex: 1, alignItems: "center", justifyContent: "center", gap: 5, height: 64 },
    pill: { alignItems: "center", gap: 1, paddingHorizontal: 8, paddingTop: 5, paddingBottom: 3, borderRadius: 18, minWidth: 58 },
    pillOn: { backgroundColor: colors.goldSoft },
    label: { fontSize: 10, color: colors.muted, fontFamily: "Cairo_600SemiBold" },
    dot: { width: 4, height: 3.5, borderRadius: 2, backgroundColor: "transparent" },
    dotOn: { width: 16, backgroundColor: colors.goldText },
    plus: { width: 48, height: 48, borderRadius: 17, alignItems: "center", justifyContent: "center", overflow: "hidden", marginHorizontal: 6 },
  }),
);
