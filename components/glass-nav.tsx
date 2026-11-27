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
const ICONS: Record<string, [Icon, Icon]> = {
  index: ["home-outline", "home"],
  video: ["play-circle-outline", "play-circle"],
  councils: ["mic-outline", "mic"],
  messages: ["chatbubble-ellipses-outline", "chatbubble-ellipses"],
  profile: ["person-outline", "person"],
};

/**
 * شريط تنقّل زجاجي عايم (كبسولة) بمؤشر ذهبي للتبويب النشط. غير متوصّل لسه:
 * هيتفعّل في app/(tabs)/_layout.tsx بـ tabBar={(p) => <GlassNav {...p} onCompose={...} />} لو المستخدم اختار تصميم v3.
 * الشاشات لازم تسيب padding سفلي ≈ 96.
 */
export function GlassNav({ state, navigation, onCompose }: BottomTabBarProps & { onCompose?: () => void }) {
  const insets = useSafeAreaInsets();
  const routes = state.routes.filter((r) => ICONS[r.name]);
  const mid = Math.floor(routes.length / 2);
  const items: Array<{ key: string; route?: (typeof routes)[number] }> = [];
  routes.forEach((r, i) => {
    if (i === mid) items.push({ key: "compose" });
    items.push({ key: r.key, route: r });
  });
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 10) + 6 }]}>
      <View style={styles.bar}>
        {items.map((it) => {
          if (!it.route) {
            return (
              <Pressable key="compose" onPress={() => { playUiSound("tap"); onCompose?.(); }} style={[styles.plus, shadow.glow("#F2C14E")]} accessibilityLabel="منشور جديد">
                <GoldFill />
                <Ionicons name="add" size={28} color={ON_GOLD} />
              </Pressable>
            );
          }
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
              <Ionicons name={focused ? on : off} size={25} color={focused ? colors.goldText : colors.muted} />
              <View style={[styles.dot, focused && styles.dotOn]} />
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
    dot: { width: 4, height: 3.5, borderRadius: 2, backgroundColor: "transparent" },
    dotOn: { width: 16, backgroundColor: colors.goldText },
    plus: { width: 48, height: 48, borderRadius: 17, alignItems: "center", justifyContent: "center", overflow: "hidden", marginHorizontal: 6 },
  }),
);
