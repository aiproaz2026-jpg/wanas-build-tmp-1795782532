import { playSfx } from "@/lib/sfx";
import { DeviceEventEmitter, I18nManager } from "react-native";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Platform, StyleSheet, View, Text } from "react-native";
import { useMemo } from "react";
import { Ionicons } from "@expo/vector-icons";
import { HapticTab } from "@/components/haptic-tab";
import { colors } from "@/constants/wanas";
import { useThemeContext } from "@/lib/theme-provider";
import { useLang } from "@/lib/i18n";
import { themedStyles, getActiveBrandPalette } from "@/lib/theme-runtime";
import { useSaveLastRoute } from "@/lib/last-route";
import { markTabSeen, useBadgeValue, useTabBadges, type TabBadges } from "@/lib/tab-badges";

/**
 * شريط التبويبات — من ناحية اليمين للي ماسك الموبايل:
 * الرئيسية · فيديو · المجالس · الونسة · الملف الشخصي (آخر حاجة شمال).
 * الإعدادات اتشالت من الشريط وبتتفتح من ☰ فوق.
 */
type IconName = React.ComponentProps<typeof Ionicons>["name"];

function TabIcon({ focused, name, activeName, label, badge }: { focused: boolean; name: IconName; activeName: IconName; label: string; badge?: keyof TabBadges }) {
  const { colorScheme, themeKey } = useThemeContext();
  const count = useBadgeValue(badge ?? "messages");
  const n = badge ? count : 0;
  return (
    <View style={[styles.pill, focused && styles.pillActive]}>
      <View>
        <Ionicons name={focused ? activeName : name} size={26} color={focused ? colors.yellow : colors.muted} />
        {n > 0 && (
          <View style={[styles.badge, { borderColor: colorScheme === "dark" ? "#000000" : "#FFFFFF" }]}>
            <Text style={styles.badgeText}>{n > 9 ? "9+" : n}</Text>
          </View>
        )}
      </View>
      <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** الضغط على التبويب النشط مرة تانية = ارجع لأعلى الصفحة وحدّث (دليل الهوية). */
const tabPressListener = (name: string) => ({ navigation }: { navigation: { isFocused: () => boolean } }) => ({
  tabPress: () => { playSfx("tab"); if (name === "video" || name === "councils") void markTabSeen(name); if (navigation.isFocused()) DeviceEventEmitter.emit("wanas:tab-reselect", name); },
});

const tabRouteOptions = (t: (k: string) => string) => ({
  index: {
    title: t("tab.home"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="home-outline" activeName="home" label={t("tab.home")} />,
  },
  video: {
    title: t("tab.video"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="play-circle-outline" activeName="play-circle" label={t("tab.video")} badge="video" />,
  },
  councils: {
    title: t("tab.councils"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="mic-outline" activeName="mic" label={t("tab.councils")} badge="councils" />,
  },
  messages: {
    title: t("tab.chat"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="chatbubbles-outline" activeName="chatbubbles" label={t("tab.chat")} badge="messages" />,
  },
  profile: {
    title: t("profile.title"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="person-outline" activeName="person" label={t("tab.profile")} />,
  },
});

const TAB_ORDER = ["index", "video", "councils", "messages", "profile"] as const;

export default function TabLayout() {
  const { colorScheme, themeKey } = useThemeContext();
  const { t, isRTL } = useLang();
  useTabBadges();
  useSaveLastRoute();
  // الترتيب المرئي: الرئيسية، فيديو، المجالس، الونسة، الملف (الرئيسية أقصى اليمين في العربي) بغض النظر عن اتجاه النظام الحالي
  const flip = I18nManager.isRTL !== isRTL;
  const tabRoute = useMemo(() => tabRouteOptions(t), [t]);
  const insets = useSafeAreaInsets();
  const bottomPadding = Platform.OS === "web" ? 12 : Math.max(insets.bottom, 8);
  const tabBarHeight = 68 + bottomPadding;
  // شريط التبويبات بيتبع ثيم التطبيق (خلفية + حد) مش لون ثابت
  const palette = getActiveBrandPalette();
  const barBg = palette?.background ?? colors.background;
  const barBorder = palette?.border ?? colors.border;
  const screenOptions = useMemo(() => ({
    headerShown: false,
    tabBarButton: HapticTab,
    tabBarShowLabel: false,
    tabBarItemStyle: { flex: 1, alignItems: "center", justifyContent: "center" } as const,
    tabBarStyle: {
      paddingTop: 8,
      paddingBottom: bottomPadding,
      height: tabBarHeight,
      backgroundColor: barBg,
      borderTopColor: barBorder,
      borderTopWidth: 0.5,
    },
  }), [bottomPadding, colorScheme, themeKey, tabBarHeight, barBg, barBorder]);

  return (
    <Tabs screenOptions={screenOptions} initialRouteName="index">
      {(flip ? [...TAB_ORDER].reverse() : TAB_ORDER).map((k) => (
        <Tabs.Screen key={k} name={k} options={tabRoute[k]} listeners={tabPressListener(k)} />
      ))}
      <Tabs.Screen name="stories" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  pill: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, paddingHorizontal: 0, paddingVertical: 5, borderRadius: 16 },
  badge: { position: "absolute", top: -4, right: -8, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: "#9B6DE8", borderWidth: 2, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  badgeText: { color: "#FFFFFF", fontSize: 10, fontFamily: "Cairo_700Bold", fontWeight: "bold", lineHeight: 13 },
  pillActive: { backgroundColor: colors.goldSoft },
  label: { fontSize: 10, color: colors.muted, fontFamily: "Cairo_600SemiBold" },
  labelActive: { color: colors.goldText },
})));
