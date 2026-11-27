import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Modal, StyleSheet, Text, View } from "react-native";
import { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

const W = 320;

/** كارت ونس القابل للمشاركة كصورة PNG: نص و/أو صورة، اسم صاحب المنشور، وعلامة ونس. بيتصدّر بجودة 1080 من غير ضغط. */
export function ShareCardModal({
  visible,
  onClose,
  text,
  handle,
  imageUrl,
  heading,
}: {
  visible: boolean;
  onClose: () => void;
  text?: string | null;
  handle?: string | null;
  imageUrl?: string | null;
  heading?: string;
}) {
  const ref = useRef<View>(null);
  const [busy, setBusy] = useState(false);
  const body = (text ?? "").trim();

  async function share() {
    setBusy(true);
    try {
      const uri = await captureRef(ref, { format: "png", quality: 1, result: "tmpfile", width: 1080, height: 1080 });
      if (!(await Sharing.isAvailableAsync())) throw new Error("no share");
      await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: "شارك الكارت" });
    } catch {
      Alert.alert("تعذّر عمل الكارت", "مقدرناش نجهّز الصورة. جرّب تاني.");
    } finally { setBusy(false); }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.back} onPress={onClose}>
        <Pressable style={styles.box} onPress={() => undefined}>
          <View ref={ref} collapsable={false} style={styles.card}>
            {imageUrl ? <Image source={{ uri: imageUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
            {imageUrl ? <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.38)" }]} /> : null}
            {heading ? <Text style={styles.heading}>{heading}</Text> : null}
            {body ? <Text style={[styles.text, { fontSize: body.length > 160 ? 15 : body.length > 70 ? 19 : 25 }]} numberOfLines={12}>{body}</Text> : null}
            <View style={styles.foot}>
              <Text style={styles.handle}>{handle ? `@${handle.replace(/^@/, "")}` : ""}</Text>
              <Text style={styles.brand}>ونس · WANAS</Text>
            </View>
          </View>
          <Pressable style={styles.go} onPress={() => void share()} disabled={busy}>
            {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.goText}>شارك الكارت</Text>}
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    back: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", alignItems: "center", justifyContent: "center" },
    box: { gap: 14, alignItems: "center" },
    card: { width: W, height: W, backgroundColor: "#1c1530", borderRadius: 18, overflow: "hidden", justifyContent: "center", padding: 22 },
    heading: { position: "absolute", top: 14, right: 18, color: "#f5c542", fontFamily: "Cairo_900Black", fontSize: 14 },
    text: { color: "#fff", textAlign: "right", writingDirection: "rtl", fontFamily: "Cairo_700Bold", lineHeight: 36 },
    foot: { position: "absolute", bottom: 12, left: 16, right: 16, flexDirection: "row", justifyContent: "space-between" },
    handle: { color: "#fff", opacity: 0.85, fontFamily: "Cairo_700Bold", fontSize: 12 },
    brand: { color: "#f5c542", fontFamily: "Cairo_900Black", fontSize: 12 },
    go: { backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 34, paddingVertical: 12 },
    goText: { color: colors.ink, fontFamily: "Cairo_700Bold" },
  }),
);
