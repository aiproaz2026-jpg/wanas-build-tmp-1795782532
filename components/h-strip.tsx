import React, { useRef } from "react";
import { I18nManager, ScrollView } from "react-native";

/** شريط أفقي يبدأ من اليمين (عربي) وما يتقطعش في LTR أو RTL. */
export function HStrip({ children, gap = 10 }: { children: React.ReactNode[]; gap?: number }) {
  const ref = useRef<ScrollView>(null);
  const rtl = I18nManager.isRTL;
  const kids = rtl ? children : [...children].reverse();
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ flexDirection: "row", gap, paddingHorizontal: 4, alignItems: "center" }}
      onContentSizeChange={() => { if (!rtl) ref.current?.scrollToEnd({ animated: false }); }}
    >
      {kids}
    </ScrollView>
  );
}

