import React, { useEffect, useRef, useState } from "react";
import { Animated, Image, StyleSheet, Text, View, useColorScheme } from "react-native";
import { useReducedMotion } from "@/lib/motion";

/**
 * شاشة البداية من دليل الهوية: لوجو W في المنتصف + WANAS (Cairo 800، تباعد 2px)
 * وفوقه «Built and programmed by» وتحته اسم المبرمج. 1.8 ثانية ثم Fade.
 * النصوص ثابتة ومش بتتترجم. الدارك: #000 + نص #FFF — اللايت: #FFF + نص #000.
 */
export function LaunchSplash() {
  const scheme = useColorScheme();
  const dark = scheme !== "light";
  const reduce = useReducedMotion();
  const [gone, setGone] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const t = setTimeout(() => {
      if (reduce) return setGone(true);
      Animated.timing(opacity, { toValue: 0, duration: 250, useNativeDriver: true }).start(() => setGone(true));
    }, 1800);
    return () => clearTimeout(t);
  }, [opacity, reduce]);

  if (gone) return null;
  const fg = dark ? "#FFFFFF" : "#000000";
  return (
    <Animated.View style={[styles.wrap, { backgroundColor: dark ? "#000000" : "#FFFFFF", opacity }]} pointerEvents="auto">
      <View style={styles.col}>
        <Text style={[styles.small, { color: fg }]}>Built and programmed by</Text>
        <Text style={[styles.author, { color: fg }]}>ABD.ALLAH ZOHAIR OMARA</Text>
        <Image source={require("../assets/images/wanas-logo-512.png")} style={styles.logo} resizeMode="contain" />
        <Text style={[styles.name, { color: fg }]}>WANAS</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFill, zIndex: 99999, elevation: 99, alignItems: "center", justifyContent: "center" },
  col: { alignItems: "center", gap: 10 },
  small: { fontSize: 12, opacity: 0.7, fontFamily: "Cairo_400Regular" },
  author: { fontSize: 13, letterSpacing: 1, fontFamily: "Cairo_700Bold" },
  logo: { width: 120, height: 120, marginVertical: 14 },
  name: { fontSize: 32, letterSpacing: 2, fontFamily: "Cairo_800ExtraBold", fontWeight: "800" },
});
