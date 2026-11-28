import React from "react";
import { Linking, Text } from "react-native";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { colors } from "@/constants/wanas";
import { WEB_BASE } from "@/lib/links";

/** رابط في نص (تعليق/رسالة/منشور): http(s) و www و wanas:// */
export const URL_RE = /((?:https?:\/\/|wanas:\/\/|www\.)[^\s<>"'()،؛]+[^\s<>"'()،؛.,!?:;])/gi;

export function openAnyLink(raw: string) {
  let url = raw.trim();
  if (/^www\./i.test(url)) url = `https://${url}`;
  try {
    if (/^wanas:\/\//i.test(url)) {
      router.push(`/${url.replace(/^wanas:\/\//i, "")}` as never);
      return;
    }
    if (url.startsWith(WEB_BASE)) {
      const p = new URL(url).searchParams.get("p");
      if (p) {
        router.push((p.startsWith("/") ? p : `/${p}`) as never);
        return;
      }
    }
  } catch { /* نفتحه برّه */ }
  void Linking.openURL(url).catch(() => undefined);
}

/** بيحوّل النص لأجزاء: الروابط تتفتح بالضغطة وتتنسخ بالضغط المطوّل. */
export function linkify(text: string, linkStyle?: object): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const parts = text.split(URL_RE);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      out.push(
        <Text
          key={`l-${i}`}
          style={[{ color: colors.goldText, textDecorationLine: "underline" }, linkStyle]}
          onPress={() => openAnyLink(part)}
          onLongPress={() => void Clipboard.setStringAsync(part)}
          suppressHighlighting
          accessibilityRole="link"
        >
          {part}
        </Text>,
      );
    } else if (part) out.push(part);
  });
  return out;
}
