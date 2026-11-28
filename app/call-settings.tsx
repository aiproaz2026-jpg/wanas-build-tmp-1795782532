import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Stack } from "expo-router";
import { colors } from "@/constants/wanas";
import { DEFAULT_CALL_SETTINGS, loadCallSettings, saveCallSettings, type CallSettings } from "@/lib/call-settings";
import { themedStyles } from "@/lib/theme-runtime";

const ROWS: { key: keyof CallSettings; title: string; hint: string }[] = [
  { key: "hqAudio", title: "جودة صوت عالية", hint: "صوت أنقى لكن بيستهلك إنترنت أكتر." },
  { key: "noiseSuppression", title: "عزل الضوضاء", hint: "بيقلل صوت الخلفية أثناء الكلام." },
  { key: "blockNonFriends", title: "منع الرنين من غير الأصدقاء", hint: "المكالمات من غير الأصدقاء متترنّش عندك." },
  { key: "quietRing", title: "رنين هادئ", hint: "اهتزاز فقط من غير صوت نغمة." },
];

export default function CallSettingsScreen() {
  const [s, setS] = useState<CallSettings>(DEFAULT_CALL_SETTINGS);
  useEffect(() => { void loadCallSettings().then(setS); }, []);
  const toggle = (k: keyof CallSettings, v: boolean) => { setS((p) => ({ ...p, [k]: v })); void saveCallSettings({ [k]: v }); };
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: "إعدادات المكالمات" }} />
      <ScrollView contentContainerStyle={styles.body}>
        {ROWS.map((r) => (
          <View key={r.key} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{r.title}</Text>
              <Text style={styles.hint}>{r.hint}</Text>
            </View>
            <Switch value={s[r.key]} onValueChange={(v) => toggle(r.key, v)} trackColor={{ true: colors.gold }} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
const styles = themedStyles(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { padding: 16, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  title: { color: colors.text, fontSize: 15, fontWeight: "bold", textAlign: "right" },
  hint: { color: colors.muted, fontSize: 12, marginTop: 2, textAlign: "right" },
}));
