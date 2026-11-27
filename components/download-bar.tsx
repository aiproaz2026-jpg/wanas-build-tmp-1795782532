import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Sharing from "expo-sharing";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { dlDismiss, useDownloads } from "@/lib/download-progress";

function mb(n: number) { return n >= 1048576 ? `${(n / 1048576).toFixed(1)} م.ب` : `${Math.max(1, Math.round(n / 1024))} ك.ب`; }

/** شريط تنزيل عائم: نسبة وحجم حقيقيين + إلغاء، وبعد الخلاص "تم الحفظ" + افتح. */
export function DownloadBar() {
  const items = useDownloads();
  if (!items.length) return null;
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      {items.map((it) => {
        const pct = it.total > 0 ? Math.min(100, Math.round((it.received / it.total) * 100)) : null;
        return (
          <View key={it.id} style={styles.card}>
            <View style={styles.row}>
              {it.status === "done" ? (
                <>
                  <Ionicons name="checkmark-circle" size={22} color={colors.green} />
                  <Text style={styles.title}>تم الحفظ</Text>
                  <Pressable onPress={() => { if (it.uri) void Sharing.shareAsync(it.uri).catch(() => undefined); dlDismiss(it.id); }} style={styles.btn}><Text style={styles.btnText}>افتح</Text></Pressable>
                  <Pressable onPress={() => dlDismiss(it.id)} hitSlop={8}><Ionicons name="close" size={18} color={colors.muted} /></Pressable>
                </>
              ) : it.status === "running" ? (
                <>
                  <Text style={styles.title} numberOfLines={1}>{it.label}</Text>
                  <Text style={styles.pct}>{pct !== null ? `${pct}%` : mb(it.received)}</Text>
                  <Pressable onPress={() => it.cancel?.()} hitSlop={8}><Ionicons name="close-circle" size={22} color={colors.red} /></Pressable>
                </>
              ) : (
                <Text style={styles.title}>{it.status === "canceled" ? "التنزيل اتلغى" : "التنزيل مش تم"}</Text>
              )}
            </View>
            {it.status === "running" && (
              <>
                <View style={styles.track}><View style={[styles.fill, { width: `${pct ?? 8}%` }]} /></View>
                {it.total > 0 && <Text style={styles.size}>{mb(it.received)} من {mb(it.total)}</Text>}
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 12, right: 12, bottom: 96, gap: 8, zIndex: 999 },
  card: { backgroundColor: "rgba(24,24,30,0.96)", borderRadius: 16, padding: 12, gap: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.12)" },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  title: { flex: 1, color: "#fff", fontFamily: "Cairo_600SemiBold", fontSize: 14, textAlign: "right" },
  pct: { color: "#F2C14E", fontFamily: "Cairo_700Bold", fontSize: 14 },
  track: { height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.18)", overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: "#F2C14E" },
  size: { color: "rgba(255,255,255,0.7)", fontFamily: "Cairo_400Regular", fontSize: 12, textAlign: "right" },
  btn: { backgroundColor: "#F2C14E", borderRadius: 10, paddingHorizontal: 14, paddingVertical: 5 },
  btnText: { color: "#000", fontFamily: "Cairo_700Bold", fontSize: 13 },
});
