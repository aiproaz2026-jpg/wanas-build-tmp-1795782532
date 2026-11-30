import React, { useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import { captureRef } from "react-native-view-shot";

/**
 * علامة ونس على المنزّل: شارة صغيرة على الفيديو + بطاقة نهاية 4 ثواني (شعار + اسم صاحب المحتوى).
 * بترجّع دالتين بيرجّعوا مسار PNG، وعناصر مخفية لازم تتحط جوه الشجرة (بره الشاشة) عشان تتصوّر.
 */
export function useWanasMark(username: string | null | undefined) {
  const badgeRef = useRef<View>(null);
  const endRef = useRef<View>(null);
  const [badgeOn, setBadgeOn] = useState(false);
  const [endOn, setEndOn] = useState(false);
  const handle = username ? `@${username}` : "@wanas";

  async function makeBadge(): Promise<string | null> {
    setBadgeOn(true);
    await new Promise((r) => setTimeout(r, 450));
    try {
      return await captureRef(badgeRef, { format: "png", result: "tmpfile" });
    } catch {
      return null;
    } finally {
      setBadgeOn(false);
    }
  }

  async function makeEndCard(): Promise<string | null> {
    setEndOn(true);
    await new Promise((r) => setTimeout(r, 400));
    try {
      return await captureRef(endRef, { format: "png", result: "tmpfile" });
    } catch {
      return null;
    } finally {
      setEndOn(false);
    }
  }

  const nodes = (
    <>
      {endOn && (
        <View
          ref={endRef}
          collapsable={false}
          style={{ position: "absolute", left: -4000, top: 0, width: 1080, height: 1080, backgroundColor: "#0B0B10", alignItems: "center", justifyContent: "center", gap: 18 }}
        >
          <Image source={require("../assets/images/icon.png")} style={{ width: 220, height: 220, borderRadius: 48 }} />
          <Text style={{ color: "#F2C14E", fontSize: 88, fontFamily: "Cairo_700Bold" }}>WANAS · ونس</Text>
          <Text style={{ color: "#fff", fontSize: 54, fontFamily: "Cairo_600SemiBold" }}>{handle}</Text>
        </View>
      )}
      {badgeOn && (
        <View ref={badgeRef} collapsable={false} style={{ position: "absolute", left: -4000, top: 0, backgroundColor: "transparent", paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Image source={require("../assets/images/icon.png")} style={{ width: 44, height: 44, borderRadius: 11 }} />
          <Text style={{ color: "#fff", fontSize: 30, fontFamily: "Cairo_700Bold", textShadowColor: "rgba(0,0,0,0.8)", textShadowRadius: 6 }}>{handle}</Text>
        </View>
      )}
    </>
  );

  return { makeBadge, makeEndCard, nodes };
}
