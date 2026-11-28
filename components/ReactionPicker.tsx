import { useReducedMotion } from "@/lib/motion";
import { ReactionBurst } from "@/components/reaction-burst-reanimated";
import { playReactionSfx } from "@/lib/sfx";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Modal, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/sound-pressable";
import * as Haptics from "expo-haptics";
import { reactions, type ReactionType, colors } from "@/constants/wanas";
import { ReactionIcon } from "@/components/reaction-icon";
import { themedStyles } from "@/lib/theme-runtime";

export type Anchor = { x: number; y: number; width: number; height: number } | null;

/**
 * «اختار تفاعلك» — حسب دليل الهوية (ص٥٤): ضغطة مطوّلة على زر التفاعل بتفتح كل التفاعلات التسعة
 * كروت بيضاء بحدّ رفيع في شبكة ٣×٣، والمختار بإطار ذهبي. صوت + حركة + اهتزاز خفيف عند الاختيار.
 */
export function ReactionPicker({ visible, onClose, onSelect, current }: { visible: boolean; onClose: () => void; onSelect: (r: ReactionType) => void; anchor?: Anchor; current?: ReactionType | null }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const rise = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReducedMotion();
  const [burst, setBurst] = useState<{ type: ReactionType; x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<ReactionType | null>(null);
  const cells = useRef<Record<string, { x: number; y: number }>>({});

  useEffect(() => {
    if (visible) {
      setPicked(null);
      setBurst(null);
      rise.setValue(0);
      if (reduceMotion) rise.setValue(1);
      else Animated.timing(rise, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    }
  }, [visible, rise, reduceMotion]);

  const gap = 10;
  const sideMargin = 16;
  const cardW = Math.floor((Math.min(width, 520) - sideMargin * 2 - gap * 2 - 32) / 3);

  function choose(r: ReactionType) {
    if (picked) return;
    setPicked(r);
    if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => undefined);
    playReactionSfx(r);
    onSelect(r);
    const c = cells.current[r];
    if (reduceMotion || !c) { onClose(); return; }
    setBurst({ type: r, x: c.x, y: c.y });
    setTimeout(() => { setBurst(null); onClose(); }, 700);
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <Animated.View
        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 8, opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }] }]}
      >
        <View style={styles.grab} />
        <Text style={styles.title}>اختار تفاعلك</Text>
        <Text style={styles.sub}>ضغطة مطوّلة على زر التفاعل بتفتح كل التفاعلات</Text>
        <View style={[styles.grid, { gap }]}>
          {reactions.map((r) => {
            const on = (picked ?? current) === r.type;
            return (
              <Pressable
                key={r.type}
                onPress={() => choose(r.type)}
                onLayout={(e) => {
                  const l = e.nativeEvent.layout;
                  cells.current[r.type] = { x: l.x + l.width / 2, y: l.y + l.height / 2 };
                }}
                style={[styles.card, { width: cardW }, on && styles.cardOn]}
                accessibilityRole="button"
                accessibilityLabel={r.type}
                accessibilityState={{ selected: on }}
              >
                <ReactionIcon type={r.type} size={40} idle={on} />
                <Text style={styles.name} numberOfLines={1}>{r.type}</Text>
              </Pressable>
            );
          })}
          {burst && (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <ReactionBurst type={burst.type} x={burst.x} y={burst.y} />
            </View>
          )}
        </View>
        <View style={styles.note}>
          <Text style={styles.noteTitle}>كل تفاعل: صوت + حركة لحظة الضغط</Text>
          <Text style={styles.noteSub}>اهتزاز خفيف · تكبير الأيقونة · طيران الأيقونة لأعلى</Text>
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.35)" },
    sheet: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      alignSelf: "center",
      maxWidth: 520,
      width: "100%",
      backgroundColor: colors.surface,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingHorizontal: 16,
      paddingTop: 8,
      shadowColor: "#000",
      shadowOpacity: 0.25,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: -4 },
      elevation: 20,
    },
    grab: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 10 },
    title: { color: colors.text, fontSize: 17, textAlign: "right", fontFamily: "Cairo_700Bold" },
    sub: { color: colors.muted, fontSize: 11.5, textAlign: "right", marginTop: 2, marginBottom: 12, fontFamily: "Cairo_400Regular" },
    grid: { flexDirection: "row-reverse", flexWrap: "wrap", justifyContent: "center" },
    card: {
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 12,
      gap: 6,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardOn: { borderColor: colors.gold, borderWidth: 2, backgroundColor: colors.goldSoft },
    name: { color: colors.text, fontSize: 12, fontFamily: "Cairo_600SemiBold" },
    note: { marginTop: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
    noteTitle: { color: colors.goldText, fontSize: 12, textAlign: "right", fontFamily: "Cairo_700Bold" },
    noteSub: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 2, fontFamily: "Cairo_400Regular" },
  }),
);
