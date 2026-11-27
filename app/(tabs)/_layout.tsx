import { DeviceEventEmitter } from "react-native";
import { Tabs, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Platform, StyleSheet, View, Text } from "react-native";
import { useEffect, useMemo } from "react";
import { Ionicons } from "@expo/vector-icons";
import { HapticTab } from "@/components/haptic-tab";
import { colors } from "@/constants/wanas";
import { useThemeContext } from "@/lib/theme-provider";
import { useLang } from "@/lib/i18n";
import { themedStyles } from "@/lib/theme-runtime";

/**
 * شريط التبويبات — من ناحية اليمين للي ماسك الموبايل:
 * الرئيسية · فيديو · المجالس · الونسة · الملف الشخصي (آخر حاجة شمال).
 * الإعدادات اتشالت من الشريط وبتتفتح من ☰ فوق.
 */
type IconName = React.ComponentProps<typeof Ionicons>["name"];

function TabIcon({ focused, name, activeName, label }: { focused: boolean; name: IconName; activeName: IconName; label: string }) {
  useThemeContext();
  return (
    <View style={[styles.pill, focused && styles.pillActive]}>
      <Ionicons name={focused ? activeName : name} size={26} color={focused ? colors.yellow : colors.muted} />
      <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {label}
      </Text>
    </View>
  );
}

/** الضغط على التبويب النشط مرة تانية = ارجع لأعلى الصفحة وحدّث (دليل الهوية). */
const tabPressListener = (name: string) => ({ navigation }: { navigation: { isFocused: () => boolean } }) => ({
  tabPress: () => { if (navigation.isFocused()) DeviceEventEmitter.emit("wanas:tab-reselect", name); },
});

const tabRouteOptions = (t: (k: string) => string) => ({
  index: {
    title: t("tab.home"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="home-outline" activeName="home" label={t("tab.home")} />,
  },
  video: {
    title: t("tab.video"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="play-circle-outline" activeName="play-circle" label={t("tab.video")} />,
  },
  councils: {
    title: t("tab.councils"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="mic-outline" activeName="mic" label={t("tab.councils")} />,
  },
  messages: {
    title: t("tab.chat"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="chatbubbles-outline" activeName="chatbubbles" label={t("tab.chat")} />,
  },
  profile: {
    title: t("profile.title"),
    tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon focused={focused} name="person-outline" activeName="person" label={t("tab.profile")} />,
  },
});

export default function TabLayout() {
  const { colorScheme } = useThemeContext();
  const { t } = useLang();
  const tabRoute = useMemo(() => tabRouteOptions(t), [t]);
  const router = useRouter();
  // أول دخول: خطوة قبول قواعد المجتمع (مرة واحدة).
  useEffect(() => {
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!data.session) return;
        if (!(await AsyncStorage.getItem("wanas.rules.accepted.v1")) && !data.session.user.user_metadata?.rules_accepted_at) router.push("/community-rules?first=1");
      } catch { /* اختياري */ }
    })();
  }, [router]);
  const insets = useSafeAreaInsets();
  const bottomPadding = Platform.OS === "web" ? 12 : Math.max(insets.bottom, 8);
  const tabBarHeight = 68 + bottomPadding;
  const screenOptions = useMemo(() => ({
    headerShown: false,
    tabBarButton: HapticTab,
    tabBarShowLabel: false,
    tabBarStyle: {
      paddingTop: 8,
      paddingBottom: bottomPadding,
      height: tabBarHeight,
      backgroundColor: colorScheme === "dark" ? "#000000" : "#FFFFFF",
      borderTopColor: colorScheme === "dark" ? "#2B2B35" : "#DCDCE4",
      borderTopWidth: 0.5,
    },
  }), [bottomPadding, colorScheme, tabBarHeight]);

  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={tabRoute.index} listeners={tabPressListener("index")} />
      <Tabs.Screen name="video" options={tabRoute.video} listeners={tabPressListener("video")} />
      <Tabs.Screen name="councils" options={tabRoute.councils} />
      <Tabs.Screen name="messages" options={tabRoute.messages} listeners={tabPressListener("messages")} />
      <Tabs.Screen name="profile" options={tabRoute.profile} />
      <Tabs.Screen name="stories" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}

const styles = themedStyles(() => (StyleSheet.create({
  pill: { alignItems: "center", justifyContent: "center", gap: 2, paddingHorizontal: 4, paddingVertical: 5, borderRadius: 16, minWidth: 56, maxWidth: "100%" },
  pillActive: { backgroundColor: colors.goldSoft },
  label: { fontSize: 10, color: colors.muted, fontFamily: "Cairo_600SemiBold" },
  labelActive: { color: colors.goldText },
})));
