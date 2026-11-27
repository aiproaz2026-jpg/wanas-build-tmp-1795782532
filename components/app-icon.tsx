import React, { memo } from "react";
import { SvgXml } from "react-native-svg";
import { FACE_ART, SYS_ART } from "@/lib/icon-art";

/** أيقونة مرسومة (وش مشاعر أو أيقونة نظام). بدل الإيموجي في الواجهة. */
export const AppIcon = memo(function AppIcon({ name, size = 24 }: { name: string; size?: number }) {
  const xml = FACE_ART[name] ?? SYS_ART[name];
  if (!xml) return null;
  return <SvgXml xml={xml} width={size} height={size} />;
});
export const hasAppIcon = (name: string) => !!(FACE_ART[name] ?? SYS_ART[name]);
