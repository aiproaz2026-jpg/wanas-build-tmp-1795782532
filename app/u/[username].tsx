import React, { useEffect, useState } from "react";
import { View, Text, ActivityIndicator } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import { colors } from "@/constants/wanas";

/** رابط مقروء للبروفايل: /u/<username> بيودّي على صفحة المستخدم. */
export default function UserByUsername() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const router = useRouter();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const name = decodeURIComponent(String(username ?? "")).replace(/^@/, "").trim();
    if (!name) { setMissing(true); return; }
    void supabase.from("profiles").select("id").ilike("username", name).limit(1).maybeSingle().then(({ data }) => {
      const id = (data as { id?: string } | null)?.id;
      if (id) router.replace({ pathname: "/user/[id]", params: { id } } as never);
      else setMissing(true);
    });
  }, [username, router]);
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background }}>
      {missing ? <Text style={{ color: colors.muted, fontSize: 15 }}>الحساب ده مش موجود</Text> : <ActivityIndicator color={colors.goldText} />}
    </View>
  );
}
