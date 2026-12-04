import React from "react";
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { useKeyboardLift } from "@/lib/keyboard-lift";

/**
 * بديل واحد لـ KeyboardAvoidingView في التطبيق كله.
 * بيسيب مسافة تحت المحتوى بقيمة الكيبورد الحقيقية (من الـime insets) بدل ما يعتمد
 * على behavior بتاع react-native اللي مش بيشتغل مع edge-to-edge على أندرويد.
 *
 * الاستخدام: نفس مكان KeyboardAvoidingView بالظبط، وبنفس الـstyle.
 * أي props تانية (behavior, keyboardVerticalOffset …) بتتجاهل بأمان عشان الاستبدال يبقى سطر واحد.
 */
export function KeyboardAvoid({
  style,
  children,
  onLayout,
}: {
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  onLayout?: (e: LayoutChangeEvent) => void;
  behavior?: unknown;
  keyboardVerticalOffset?: number;
  contentContainerStyle?: StyleProp<ViewStyle>;
  enabled?: boolean;
  [key: string]: unknown;
}) {
  const { lift, onLayout: measure } = useKeyboardLift();
  const handleLayout = React.useCallback(
    (e: LayoutChangeEvent) => {
      measure(e);
      onLayout?.(e);
    },
    [measure, onLayout],
  );
  return (
    <View style={[styles.root, style]} onLayout={handleLayout}>
      {children}
      {lift > 0 ? <View pointerEvents="none" style={{ height: lift }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
