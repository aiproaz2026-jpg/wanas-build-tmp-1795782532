import React, { useEffect, useState } from "react";
import { IText } from "@/components/app-icon";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";

/** كارت «في مثل هذا اليوم»: بيظهر بس لو فيه ذكريات النهارده والميزة شغالة. */
export function OnThisDayCard() {
  const router = useRouter();
  const [n, setN] = useState(0);
  useEffect(() => {
    void (async () => {
      const { data } = await supabase.rpc("on_this_day", { p_limit: 20 });
      setN(Array.isArray(data) ? data.length : 0);
    })();
  }, []);
  if (!n) return null;
  return (
    <Pressable style={styles.card} onPress={() => router.push("/on-this-day" as never)} accessibilityLabel="في مثل هذا اليوم">
      <Ionicons name="time-outline" size={22} color={colors.goldText} />
      <View style={{ flex: 1 }}>
        <IText style={styles.t}>في مثل هذا اليوم 💛</IText>
        <Text style={styles.s}>عندك {n} {n === 1 ? "ذكرى" : "ذكريات"} من السنين اللي فاتت</Text>
      </View>
      <Ionicons name="chevron-back" size={16} color={colors.muted} />
    </Pressable>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    card: { flexDirection: "row-reverse", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.gold, padding: 14 },
    t: { color: colors.text, fontFamily: "Cairo_700Bold", textAlign: "right" },
    s: { color: colors.muted, fontFamily: "Cairo_600SemiBold", fontSize: 12, textAlign: "right" },
  }),
);
