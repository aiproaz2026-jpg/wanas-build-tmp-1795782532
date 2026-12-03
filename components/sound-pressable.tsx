import React, { forwardRef } from "react";
import { Pressable as RNPressable, StyleSheet, type PressableProps, type StyleProp, type View, type ViewStyle } from "react-native";
import { playUiSound } from "@/lib/ui-sounds";

/**
 * بديل `Pressable` بتاع react-native: نفس الـprops بالظبط، بس بيشغّل «تكة» ونس
 * عند الضغط (وضغطة مطوّلة بتشغّل صوت القائمة). أي زرار في التطبيق بيستخدم
 * المكوّن ده بياخد الصوت تلقائيًا.
 */
/** حالة الضغط: الزرار بيبهت شوية وهو مضغوط عشان الواحد يحس إنه مسموع (من غير ما نغيّر التخطيط). الطبقات المطلقة بتفضل زي ما هي. */
function pressStyle(style: PressableProps["style"]): PressableProps["style"] {
  return (state) => {
    const base = typeof style === "function" ? style(state) : style;
    let abs = false;
    let hasTf = false;
    try { const fl = StyleSheet.flatten(base as StyleProp<ViewStyle>) ?? {}; abs = fl.position === "absolute"; hasTf = !!fl.transform; } catch { abs = false; }
    if (abs || !state.pressed) return base;
    return hasTf ? [base, { opacity: 0.85 }] : [base, { opacity: 0.88, transform: [{ scale: 0.975 }] }];
  };
}

export const Pressable = forwardRef<View, PressableProps>(function SoundPressable(
  { onPress, onLongPress, style, ...rest },
  ref,
) {
  return (
    <RNPressable
      {...rest}
      ref={ref}
      style={pressStyle(style)}
      onPress={
        onPress
          ? (event) => {
              // صوت الزرار مايقفش الضغطة لو حصلت مشكلة في الصوت
              try { playUiSound("tap"); } catch {}
              onPress(event);
            }
          : undefined
      }
      onLongPress={
        onLongPress
          ? (event) => {
              try { playUiSound("menu"); } catch {}
              onLongPress(event);
            }
          : undefined
      }
    />
  );
});

export default Pressable;
