import React from "react";
import { Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { GoldFill } from "@/components/gold-fill";
import { ReactionIcon } from "@/components/reaction-icon";
import { ON_GOLD, shadow } from "@/lib/design";

/** حالة فاضية دافية: أيقونة مرسومة + عنوان + سطر شرح + زر ذهبي اختياري. */
export function EmptyState({ title, hint, cta, onCta, icon = "ونسّتني" }: { title: string; hint?: string; cta?: string; onCta?: () => void; icon?: string }) {
  return (
    <View style={{ alignItems: "center", paddingHorizontal: 32, paddingTop: 36, gap: 8 }}>
      <View style={{ width: 112, height: 112, borderRadius: 56, backgroundColor: colors.goldSoft, alignItems: "center", justifyContent: "center", marginBottom: 8 }}>
        <ReactionIcon type={icon} size={72} idle />
      </View>
      <Text style={{ color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 17 }}>{title}</Text>
      {!!hint && <Text style={{ color: colors.muted, fontFamily: "Cairo_400Regular", fontSize: 13.5, lineHeight: 24, textAlign: "center" }}>{hint}</Text>}
      {!!cta && (
        <Pressable onPress={onCta} style={[{ marginTop: 14, height: 44, paddingHorizontal: 26, borderRadius: 22, alignItems: "center", justifyContent: "center", overflow: "hidden" }, shadow.glow("#F2C14E")]}>
          <GoldFill />
          <Text style={{ color: ON_GOLD, fontFamily: "Cairo_700Bold", fontSize: 14 }}>{cta}</Text>
        </Pressable>
      )}
    </View>
  );
}
