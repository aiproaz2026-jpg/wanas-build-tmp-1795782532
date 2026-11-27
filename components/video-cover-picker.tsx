import React, { useEffect, useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import * as ImagePicker from "expo-image-picker";
import * as VideoThumbnails from "expo-video-thumbnails";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

/**
 * «غلاف الفيديو» قبل النشر: شريط لقطات (٨) أو صورة من المعرض.
 * الافتراضي: أول لقطة. الاختيار بيتبعت فورًا للمعاينة عبر onChange.
 */
export function VideoCoverPicker({ uri, durationSec, value, onChange }: { uri: string; durationSec?: number; value: string | null; onChange: (u: string | null) => void }) {
  const [frames, setFrames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const total = Math.max(1, Math.round((durationSec ?? 8) * 1000));
      const out: string[] = [];
      for (let i = 0; i < 8; i++) {
        try {
          const t = Math.min(total - 100, Math.round((total / 8) * i + 200));
          const r = await VideoThumbnails.getThumbnailAsync(uri, { time: Math.max(0, t), quality: 0.7 });
          out.push(r.uri);
        } catch { /* لقطة فاشلة بتتخطى */ }
        if (!alive) return;
      }
      if (!alive) return;
      setFrames(out);
      setLoading(false);
      if (out.length && !value) onChange(out[0]);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  async function fromGallery() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, quality: 0.9 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    if (Math.min(a.width, a.height) < 720) {
      const { Alert } = await import("react-native");
      Alert.alert("الصورة صغيرة", "الحد الأدنى 720px على الضلع الأقصر.");
      return;
    }
    onChange(a.uri);
  }

  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Text style={styles.title}>غلاف الفيديو</Text>
        <Pressable onPress={fromGallery} style={styles.gal} accessibilityRole="button"><Text style={styles.galText}>اختر من المعرض</Text></Pressable>
      </View>
      {loading ? <ActivityIndicator color={colors.gold} /> : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, flexDirection: "row-reverse" }}>
          {frames.map((f, i) => (
            <Pressable key={f} onPress={() => onChange(f)} accessibilityLabel={`لقطة ${i + 1} من ${frames.length}`} style={[styles.frame, value === f && styles.frameOn]}>
              <Image source={{ uri: f }} style={styles.img} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      {!!value && (
        <View style={styles.previewRow}>
          {([["الشبكة 1:1", 1], ["الفيد 16:9", 16 / 9], ["عمودي 9:16", 9 / 16]] as const).map(([l, r]) => (
            <View key={l} style={{ alignItems: "center", gap: 4 }}>
              <Image source={{ uri: value }} style={{ width: 56, aspectRatio: r, borderRadius: 8 }} resizeMode="cover" />
              <Text style={styles.cap}>{l}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    box: { padding: 10, gap: 8 },
    head: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center" },
    title: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold" },
    gal: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.goldText },
    galText: { color: colors.goldText, fontSize: 12 },
    frame: { width: 64, height: 90, borderRadius: 10, overflow: "hidden", borderWidth: 3, borderColor: "transparent" },
    frameOn: { borderColor: colors.gold },
    img: { width: "100%", height: "100%" },
    previewRow: { flexDirection: "row-reverse", justifyContent: "space-around", alignItems: "flex-end" },
    cap: { color: colors.muted, fontSize: 10 },
  }),
);
