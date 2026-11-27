import React, { forwardRef } from "react";
import { Pressable as RNPressable, type PressableProps, type View } from "react-native";
import { playUiSound } from "@/lib/ui-sounds";

/**
 * بديل `Pressable` بتاع react-native: نفس الـprops بالظبط، بس بيشغّل «تكة» ونس
 * عند الضغط (وضغطة مطوّلة بتشغّل صوت القائمة). أي زرار في التطبيق بيستخدم
 * المكوّن ده بياخد الصوت تلقائيًا.
 */
export const Pressable = forwardRef<View, PressableProps>(function SoundPressable(
  { onPress, onLongPress, ...rest },
  ref,
) {
  return (
    <RNPressable
      {...rest}
      ref={ref}
      onPress={
        onPress
          ? (event) => {
              playUiSound("tap");
              onPress(event);
            }
          : undefined
      }
      onLongPress={
        onLongPress
          ? (event) => {
              playUiSound("menu");
              onLongPress(event);
            }
          : undefined
      }
    />
  );
});

export default Pressable;
