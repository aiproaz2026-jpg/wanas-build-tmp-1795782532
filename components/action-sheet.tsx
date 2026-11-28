import React, { useEffect, useRef } from "react";
import { useKeyboardLift } from "@/lib/keyboard-lift";
import { Animated, Easing, Modal, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

/**
 * شيت الإجراءات الموحّد — زي فيسبوك/إنستجرام:
 * قسم بعنوان صغير + صفوف بأيقونة وشرح اختياري، مجموعات منفصلة بخط رفيع،
 * ارتفاع محدد بتمرير، RTL، وبيتبع الثيم (فاتح/غامق) مع إنستس أسفل الشاشة.
 */
export type SheetIcon = keyof typeof Ionicons.glyphMap;

export type SheetItem = {
  key: string;
  label: string;
  icon?: SheetIcon;
  hint?: string;
  danger?: boolean;
  /** علامة صغيرة على اليمين: «مفعّل» / «مقفول» … */
  badge?: string | null;
  busy?: boolean;
  /** مفتاح تشغيل/إيقاف: لو متحدد الصف بيتعرض كمفتاح ذهبي ومبيقفلش الشيت */
  toggle?: boolean;
  /** نص الحالة تحت الاسم («مفتوحة» / «مقفولة») */
  state?: string;
  /** عنصر بديل على الطرف (زي Switch) — لو موجود بيحل مكان السهم */
  trailing?: React.ReactNode;
  onPress: () => void;
};

export type SheetSection = {
  key: string;
  title?: string;
  items: SheetItem[];
  /** grid = بلاطات مدمجة 3 في الصف */
  layout?: "grid";
};

export function ActionSheet({
  visible,
  onClose,
  title,
  subtitle,
  pill,
  sections,
  extra,
  footer,
  maxHeight = "78%",
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string | null;
  /** كبسولة ذهبية جنب العنوان (منشورك / منشور غيرك / فيديوك) */
  pill?: string | null;
  sections: SheetSection[];
  /** محتوى مخصص بين العنوان والأقسام (شرائح سرعة/جودة …) */
  extra?: React.ReactNode;
  footer?: React.ReactNode;
  maxHeight?: `${number}%` | number;
}) {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const { lift: kb, onLayout: onKbLayout } = useKeyboardLift();
  const sheetMax = Math.max(220, Math.min(win.height * 0.84, win.height - kb - Math.max(insets.top, 24) - 16));
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, {
      toValue: visible ? 1 : 0,
      duration: visible ? 190 : 140,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, anim]);
  const drag = useRef(new Animated.Value(0)).current;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => { if (visible) drag.setValue(0); }, [visible, drag]);
  // سحب المقبض/العنوان لتحت يقفل الشيت (المنطقة دي بس، فمفيش تعارض مع تمرير القائمة)
  // لمس خام على منطقة العنوان (مش بنعتمد على نظام الـresponder عشان الـPressable الأب مايسرقش الحركة)
  const touch = useRef({ y0: 0, t0: 0, on: false }).current;
  const finishDrag = (dy: number, dt: number) => {
    touch.on = false;
    const vy = dy / Math.max(dt, 1);
    if (dy > 90 || (dy > 30 && vy > 0.9)) {
      Animated.timing(drag, { toValue: 700, duration: 160, useNativeDriver: true }).start(() => closeRef.current());
    } else {
      Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
    }
  };
  const pan = {
    onTouchStart: (e: { nativeEvent: { pageY: number } }) => { touch.y0 = e.nativeEvent.pageY; touch.t0 = Date.now(); touch.on = true; },
    onTouchMove: (e: { nativeEvent: { pageY: number } }) => { if (touch.on) { const dy = e.nativeEvent.pageY - touch.y0; if (dy > 0) drag.setValue(dy); } },
    onTouchEnd: (e: { nativeEvent: { pageY: number } }) => { if (touch.on) finishDrag(e.nativeEvent.pageY - touch.y0, Date.now() - touch.t0); },
    onTouchCancel: () => { touch.on = false; Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(); },
  };
  const baseY = anim.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  const translateY = Animated.add(baseY, drag);
  const shown = sections.filter((s) => s.items.length > 0);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onLayout={onKbLayout} onPress={onClose} accessibilityLabel="إغلاق القائمة">
        <Animated.View style={{ transform: [{ translateY }], opacity: anim, width: "100%", marginBottom: kb }}>
          <Pressable style={[styles.sheet, { paddingBottom: Math.max(18, insets.bottom + 10), maxHeight: sheetMax }]} onPress={() => undefined}>
            <View {...pan} collapsable={false}>
            <View style={styles.grab} />
            <View style={styles.head}>
              <Text style={styles.title} numberOfLines={1}>{title}</Text>
              {pill ? (
                <View style={styles.pill}><Text style={styles.pillTx}>{pill}</Text></View>
              ) : (
                <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn} accessibilityLabel="إغلاق">
                  <Ionicons name="close" size={19} color={colors.text} />
                </Pressable>
              )}
            </View>
            </View>
            {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
            {!!extra && <View style={{ marginBottom: 6 }}>{extra}</View>}
            <ScrollView
              style={{ flexShrink: 1, maxHeight: typeof maxHeight === "string" ? undefined : maxHeight }}
              contentContainerStyle={styles.scroll}
              showsVerticalScrollIndicator={false}
            >
              {shown.map((section, si) => (
                <View key={section.key} style={[styles.section, si > 0 && styles.sectionGap]}>
                  {!!section.title && <Text style={styles.sectionTitle}>{section.title}</Text>}
                  {section.layout === "grid" && FORCE_GRID ? (
                    <View style={styles.grid}>
                      {section.items.map((item) => (
                        <Tile key={item.key} item={item} onClose={onClose} />
                      ))}
                    </View>
                  ) : (
                    section.items.map((item, ii) => (
                      <View key={item.key}>
                        {ii > 0 && <View style={styles.sep} />}
                        <Row item={item} onClose={onClose} />
                      </View>
                    ))
                  )}
                </View>
              ))}
              {!!footer && <View style={{ marginTop: 10 }}>{footer}</View>}
            </ScrollView>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const FORCE_GRID = false; // المستخدم عايز كل الخيارات تحت بعض في قايمة

function GoldSwitch({ on }: { on: boolean }) {
  return (
    <View style={[styles.sw, on && styles.swOn]}>
      <View style={[styles.knob, on && styles.knobOn]} />
    </View>
  );
}

function Tile({ item, onClose }: { item: SheetItem; onClose: () => void }) {
  const hasToggle = typeof item.toggle === "boolean";
  const on = item.toggle === true;
  const tint = item.danger ? colors.red : on ? colors.ink : colors.text;
  return (
    <Pressable
      style={[styles.tile, on && styles.tileOn, item.danger && styles.tileDanger]}
      disabled={item.busy}
      onPress={() => {
        if (hasToggle || item.trailing) return item.onPress();
        onClose();
        setTimeout(item.onPress, 120);
      }}
      accessibilityRole={hasToggle ? "switch" : "button"}
      accessibilityState={hasToggle ? { checked: on } : undefined}
      accessibilityLabel={item.label}
    >
      {!!item.icon && <Ionicons name={item.icon} size={20} color={on ? colors.ink : item.danger ? colors.red : colors.goldText} />}
      <Text style={[styles.tileLabel, { color: tint }]} numberOfLines={2}>{item.label}</Text>
      {!!item.state && <Text style={[styles.tileState, on && { color: colors.ink }]} numberOfLines={1}>{item.state}</Text>}
    </Pressable>
  );
}

function Row({ item, onClose }: { item: SheetItem; onClose: () => void }) {
  const tint = item.danger ? colors.red : colors.text;
  const bg = item.danger ? "rgba(237,85,101,0.14)" : colors.surface2;
  return (
    <Pressable
      style={styles.row}
      disabled={item.busy}
      onPress={() => {
        if (typeof item.toggle === "boolean") return item.onPress();
        onClose();
        // نخلي الشيت يقفل الأول عشان الانتقال يبان نضيف
        setTimeout(item.onPress, 120);
      }}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      accessibilityHint={item.hint}
    >
      {!!item.icon && (
        <View style={[styles.iconBox, { backgroundColor: bg }]}>
          <Ionicons name={item.icon} size={18} color={tint} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={[styles.label, item.danger && { color: colors.red }]} numberOfLines={1}>{item.label}</Text>
        {!!(item.hint || item.state) && <Text style={styles.hint} numberOfLines={2}>{item.hint || item.state}</Text>}
      </View>
      {!!item.badge && <Text style={styles.badge}>{item.badge}</Text>}
      {typeof item.toggle === "boolean" && <GoldSwitch on={item.toggle} />}
      {item.busy ? (
        <Ionicons name="hourglass-outline" size={15} color={colors.muted} />
      ) : item.trailing ? (
        item.trailing
      ) : null}
    </Pressable>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.58)", justifyContent: "flex-end" },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingTop: 8,
      paddingHorizontal: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      shadowColor: "#000",
      shadowOpacity: 0.35,
      shadowRadius: 22,
      shadowOffset: { width: 0, height: -6 },
      elevation: 18,
    },
    grab: { alignSelf: "center", width: 42, height: 4, borderRadius: 2, backgroundColor: colors.surface3, marginBottom: 6 },
    head: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 10, paddingHorizontal: 2 },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right", flex: 1 },
    pill: { backgroundColor: colors.gold, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 4 },
    pillTx: { color: colors.ink, fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    closeBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
    subtitle: { color: colors.muted, fontSize: 12, textAlign: "right", fontFamily: "Cairo_600SemiBold", marginTop: 2, paddingHorizontal: 2 },
    scroll: { paddingTop: 6, paddingBottom: 4 },
    section: { paddingHorizontal: 2, paddingVertical: 2 },
    sectionGap: { marginTop: 10 },
    sectionTitle: { color: colors.muted, fontSize: 13, fontFamily: "Cairo_700Bold", textAlign: "right", paddingHorizontal: 10, paddingTop: 6, paddingBottom: 2, letterSpacing: 0.2 },
    sep: { height: 0 },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingVertical: 3, paddingHorizontal: 8, minHeight: 44 },
    iconBox: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" },
    label: { color: colors.text, fontSize: 14.5, fontFamily: "Cairo_600SemiBold", textAlign: "right" },
    hint: { color: colors.muted, fontSize: 11.5, textAlign: "right", marginTop: 1, fontFamily: "Cairo_400Regular" },
    grid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, paddingTop: 4 },
    tile: { width: "31.6%", minHeight: 74, borderRadius: 16, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 6, paddingVertical: 8 },
    tileOn: { backgroundColor: colors.gold },
    tileDanger: { backgroundColor: "rgba(237,85,101,0.14)" },
    tileLabel: { fontSize: 12.5, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "center" },
    tileState: { fontSize: 10.5, fontFamily: "Cairo_600SemiBold", color: colors.muted, textAlign: "center" },
    sw: { width: 42, height: 24, borderRadius: 12, backgroundColor: colors.surface3, justifyContent: "center", paddingHorizontal: 3, alignItems: "flex-start" },
    swOn: { backgroundColor: colors.gold, alignItems: "flex-end" },
    knob: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.muted },
    knobOn: { backgroundColor: colors.ink },
    badge: { color: colors.goldText, fontSize: 11, fontFamily: "Cairo_700Bold", backgroundColor: colors.surface3, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  })
);
