import React, { useEffect, useState } from "react";
import { IText } from "@/components/app-icon";
import { Alert, Modal, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export type Scope = "all" | "friends" | "me";
const SCOPES: [Scope, string][] = [["all", "الجميع"], ["friends", "الأصدقاء"], ["me", "أنا بس"]];
const TYPES: [string, string][] = [["image", "🖼 الصور"], ["video", "🎬 الفيديوهات"], ["file", "📄 الملفات"], ["voice", "🎙 الفويسات"], ["audio", "🎵 المقاطع الصوتية"]];
export const DL_DEFAULT_KEY = "wanas.dlDefault";

type Music = { dl?: Scope; dlt?: Record<string, Scope>; wm?: number } & Record<string, unknown>;

/** خصوصية التنزيل (القسم 17): درجة عامة + استثناء لكل نوع + علامة مائية اختيارية + جعلها افتراضي. */
export function DownloadPrivacySheet({ visible, postId, onClose }: { visible: boolean; postId: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [m, setM] = useState<Music>({});
  const [asDefault, setAsDefault] = useState(false);
  useEffect(() => {
    if (!visible) return;
    void (async () => {
      const { data } = await supabase.from("posts").select("music").eq("id", postId).maybeSingle();
      setM((data?.music as Music | null) ?? {});
      const d = await AsyncStorage.getItem(DL_DEFAULT_KEY).catch(() => null);
      setAsDefault(!!d);
    })().catch(() => undefined);
  }, [visible, postId]);

  async function patch(p: Partial<Music>) {
    const { data, error } = await supabase.rpc("patch_post_music", { p_post: postId, p_patch: p });
    if (error) { Alert.alert("مش تم", errorMessage(error)); return; }
    setM((data as Music) ?? { ...m, ...p });
  }
  const general = m.dl ?? "all";
  function setType(t: string, s: Scope | null) {
    const next = { ...(m.dlt ?? {}) };
    if (s) next[t] = s; else delete next[t];
    void patch({ dlt: next });
  }
  async function toggleDefault(v: boolean) {
    setAsDefault(v);
    if (v) await AsyncStorage.setItem(DL_DEFAULT_KEY, JSON.stringify({ dl: general, dlt: m.dlt ?? {}, wm: m.wm ? 1 : 0 })).catch(() => undefined);
    else await AsyncStorage.removeItem(DL_DEFAULT_KEY).catch(() => undefined);
  }
  const Chip = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]}><Text style={[styles.chipText, on && { color: colors.ink }]}>{label}</Text></Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.back} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom + 8) }]} onPress={() => undefined}>
          <Text style={styles.title}>مين يقدر ينزّل محتوى المنشور؟</Text>
          <Text style={styles.note}>ده تقييد جوه ونس (الزر بيتقفل لغيرك)، مش حماية كاملة من حد بيصوّر الشاشة.</Text>
          <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 20 }}>
            <View style={styles.chips}>{SCOPES.map(([k, l]) => <Chip key={k} on={general === k} label={l} onPress={() => void patch({ dl: k })} />)}</View>
            <Text style={styles.sub}>حسب نوع المحتوى (اختياري)</Text>
            {TYPES.map(([t, label]) => {
              const cur = m.dlt?.[t] ?? null;
              return (
                <View key={t} style={styles.typeRow}>
                  <IText style={styles.typeLabel}>{label}</IText>
                  <View style={styles.chips}>
                    <Chip on={!cur} label="زي العام" onPress={() => setType(t, null)} />
                    {SCOPES.map(([k, l]) => <Chip key={k} on={cur === k} label={l} onPress={() => setType(t, k)} />)}
                  </View>
                </View>
              );
            })}
            <View style={styles.sw}>
              <Switch value={m.wm !== 0} onValueChange={(v) => void patch({ wm: v ? 1 : 0 })} trackColor={{ true: colors.gold }} />
              <Text style={styles.typeLabel}>علامة مائية باسمي على الصور المنزّلة</Text>
            </View>
            <View style={styles.sw}>
              <Switch value={asDefault} onValueChange={(v) => void toggleDefault(v)} trackColor={{ true: colors.gold }} />
              <Text style={styles.typeLabel}>اجعل الدرجة دي الافتراضي لمنشوراتي الجديدة</Text>
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    back: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, gap: 10, maxHeight: "85%" },
    title: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 17, textAlign: "right" },
    note: { color: colors.muted, fontSize: 12, textAlign: "right", fontFamily: "Cairo_600SemiBold" },
    sub: { color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 6 },
    chips: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    chip: { borderRadius: 999, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 6 },
    chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
    chipText: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 12 },
    typeRow: { gap: 6 },
    typeLabel: { color: colors.text, fontFamily: "Cairo_700Bold", textAlign: "right", flex: 1 },
    sw: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  }),
);
