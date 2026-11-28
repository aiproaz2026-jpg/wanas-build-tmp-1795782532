import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, Linking } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import Constants from "expo-constants";
import { colors } from "@/constants/wanas";
import { loadAppConfig, versionLess } from "@/lib/app-config";
import { themedStyles } from "@/lib/theme-runtime";

/** تحديث إجباري: لو نسخة التطبيق أقل من min_app_version في app_config نعرض شاشة تحديث بدل التطبيق. */
export function UpdateGate({ children }: { children: React.ReactNode }) {
  const [block, setBlock] = useState<{ url: string } | null>(null);
  useEffect(() => {
    void loadAppConfig().then((c) => {
      const cur = Constants.expoConfig?.version ?? "0.0.0";
      if (versionLess(cur, c.minAppVersion)) setBlock({ url: c.updateUrl });
    });
  }, []);
  if (!block) return <>{children}</>;
  return (
    <View style={s.wrap}>
      <Text style={s.title}>لازم تحدّث ونس</Text>
      <Text style={s.sub}>الإصدار اللي معاك قديم ومش هيشتغل صح. حمّل آخر نسخة عشان تكمّل.</Text>
      {!!block.url && <Pressable style={s.btn} onPress={() => Linking.openURL(block.url)}><Text style={s.btnTx}>تحديث الآن</Text></Pressable>}
    </View>
  );
}
const s = themedStyles(() => StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.background, justifyContent: "center", padding: 24, gap: 14 },
  title: { color: colors.text, fontSize: 24, fontFamily: "Cairo_900Black", textAlign: "center" },
  sub: { color: colors.muted, fontSize: 14, textAlign: "center", lineHeight: 23 },
  btn: { backgroundColor: colors.gold, minHeight: 54, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  btnTx: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 15 },
}));
