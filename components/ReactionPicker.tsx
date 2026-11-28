import { useReducedMotion } from "@/lib/motion";
import { ReactionBurst } from "@/components/reaction-burst-reanimated";
import { playReactionSfx } from "@/lib/sfx";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Modal, PanResponder, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import * as Haptics from "expo-haptics";
import { reactions, type ReactionType, colors } from "@/constants/wanas";
import { playReactionSound } from "@/lib/reactions";
import { ReactionIcon } from "@/components/reaction-icon";
import { themedStyles } from "@/lib/theme-runtime";
import { physLeft } from "@/lib/phys";

export type Anchor = { x: number; y: number; width: number; height: number } | null;

/**
 * شريط تفاعلات عائم وصغير (كبسولة) بيظهر فوق زر التفاعل عند الضغط المطوّل — ٩ تفاعلات في صف واحد.
 * كل إيموجي بيكبر لحظة اللمس ويظهر اسمه فوقه، ومعاه اهتزاز خفيف وصوت.
 */
export function ReactionPicker({ visible, onClose, onSelect, anchor, current }: { visible: boolean; onClose: () => void; onSelect: (r: ReactionType) => void; anchor?: Anchor; current?: ReactionType | null }) {
  const { width, height } = useWindowDimensions();
  const pop = useRef(new Animated.Value(0)).current;
  const [hover, setHover] = useState<ReactionType | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (visible) {
      setHover(null);
      pop.setValue(0);
      if (reduceMotion) pop.setValue(1);
      else Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 7, tension: 140 }).start();
    }
  }, [visible, pop, reduceMotion]);

  const PAD = 14;
  // ترتيب العرض من الشمال لليمين زي التصميم المعتمد (بالترتيب المعتمد في pr-2: أحببته في الوسط)
  const ORDER: ReactionType[] = ["لا أوافقك الرأي", "سخسخني", "أبكاني", "أدعمه", "أحببته", "مبهر", "أثر فيّ", "ورود", "ونسّتني"];
  const barWidth = Math.min(width - 28, 9 * 44 + PAD * 2);
  const itemW = (barWidth - PAD * 2) / 9;
  const barHeight = 60;
  const left = anchor ? Math.max(14, Math.min(width - barWidth - 14, anchor.x + anchor.width / 2 - barWidth / 2)) : (width - barWidth) / 2;
  const top = anchor ? Math.max(70, anchor.y - barHeight - 16) : height / 2 - barHeight / 2;
  const hoverRef = useRef<ReactionType | null>(null);
  const geo = useRef({ left, itemW, PAD });
  geo.current = { left, itemW, PAD };

  function typeAt(pageX: number): ReactionType | null {
    const g = geo.current;
    // الشريط RTL: أول تفاعل على اليمين
    const fromLeft = (pageX - g.left - g.PAD) / g.itemW;
    const idx = Math.floor(fromLeft);
    if (idx < 0 || idx >= ORDER.length || fromLeft < -0.3) return null;
    return ORDER[idx];
  }
  function setH(t: ReactionType | null) {
    if (hoverRef.current !== t) {
      hoverRef.current = t;
      setHover(t);
      if (t && Platform.OS !== "web") void Haptics.selectionAsync().catch(() => undefined);
    }
  }
  const [burst, setBurst] = useState<{ type: ReactionType; x: number; y: number } | null>(null);
  function choose(r: ReactionType) {
    playReactionSfx(r);
    onSelect(r);
    const i = ORDER.indexOf(r);
    if (reduceMotion || i < 0) { onClose(); return; }
    // انفجار مرسوم خاص بكل تفاعل، وبعده نقفل الشريط
    setBurst({ type: r, x: left + PAD + i * itemW + itemW / 2, y: top + barHeight / 2 });
    setTimeout(() => { setBurst(null); onClose(); }, 800);
  }
  // اللمس والسحب فوق الشريط: الإيموجي تحت صباعك بيكبر، وإفلات الصباع بيختاره
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => setH(typeAt(e.nativeEvent.pageX)),
      onPanResponderMove: (e) => setH(typeAt(e.nativeEvent.pageX)),
      onPanResponderRelease: (e) => {
        const t = typeAt(e.nativeEvent.pageX);
        hoverRef.current = null;
        setHover(null);
        if (t) choose(t);
      },
      onPanResponderTerminate: () => setH(null),
    }),
  ).current;
  const chooseRef = useRef(choose);
  chooseRef.current = choose;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {hover && (
          <View style={[styles.tipWrap, { ...physLeft(left + PAD + ORDER.indexOf(hover) * itemW + itemW / 2 - 60), width: 120, top: top - 62 }]} pointerEvents="none">
            <Text style={styles.tipText}>{hover}</Text>
          </View>
        )}
        <Animated.View
          {...pan.panHandlers}
          style={[
            styles.bar,
            { width: barWidth, height: barHeight, ...physLeft(left), top, opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }, { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] },
          ]}
        >
          {ORDER.map((t, i) => {
            const r = reactions.find((x) => x.type === t)!;
            const on = hover === r.type;
            return (
              <View key={r.type} style={[styles.item, { width: itemW, position: "absolute", ...physLeft(PAD + i * itemW), top: 0, height: barHeight }]} pointerEvents="none">
                <View style={on ? styles.iconOn : undefined}><ReactionIcon type={r.type} size={on ? 48 : 34} idle={on} /></View>
                {current === r.type && <View style={[styles.dot, { backgroundColor: r.color }]} />}
              </View>
            );
          })}
        </Animated.View>
        {burst && <ReactionBurst type={burst.type} x={burst.x} y={burst.y} />}
      </Pressable>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.25)" },
    bar: {
      position: "absolute",
      flexDirection: "row-reverse",
      alignItems: "center",
      paddingHorizontal: 0,
      borderRadius: 30,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: "#F2C85B66",
      shadowColor: "#000",
      shadowOpacity: 0.3,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
      elevation: 14,
    },
    item: { height: 60, alignItems: "center", justifyContent: "center" },
    emoji: { fontSize: 26 },
    iconOn: { transform: [{ translateY: -16 }] },
    dot: { position: "absolute", bottom: 4, width: 5, height: 5, borderRadius: 3 },
    tipWrap: { position: "absolute", alignItems: "center" },
    tip: { position: "absolute", top: -30, alignSelf: "center", left: 0, right: 0, alignItems: "center" },
    tipText: { color: colors.text, backgroundColor: colors.surface2, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3, fontSize: 11, overflow: "hidden", fontFamily: "Cairo_600SemiBold" },
  }),
);
