import React from "react";
import { RefreshControl as RNRefreshControl, type RefreshControlProps } from "react-native";
import { playUiSound } from "@/lib/ui-sounds";

/**
 * بديل `RefreshControl`: نفس السلوك، بس بيشغّل صوت «سحب للتحديث» ونس.
 * أي شاشة بتستخدمه بتاخد الصوت من غير كود إضافي.
 */
export function RefreshControl({ onRefresh, ...rest }: RefreshControlProps) {
  return (
    <RNRefreshControl
      {...rest}
      onRefresh={() => {
        playUiSound("refresh");
        onRefresh?.();
      }}
    />
  );
}

export default RefreshControl;
