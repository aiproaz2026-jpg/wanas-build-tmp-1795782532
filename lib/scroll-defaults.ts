import React from "react";

/**
 * افتراضيات التمرير لكل التطبيق: من غير شريط التمرير الرمادي على الحافة، ومن غير وهج/تمدد الحافة في أندرويد.
 * بتتركّب مرة واحدة قبل أول رسم، وأي شاشة تقدر تعدّل الـprops بنفسها لو محتاجة (الـprops الصريحة بتغلب).
 * مفيش أي تغيير في التخطيط أو الألوان.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const RN = require("react-native") as Record<string, unknown>;
const DEFAULTS = { showsVerticalScrollIndicator: false, showsHorizontalScrollIndicator: false, overScrollMode: "never", keyboardShouldPersistTaps: "handled" } as const;

for (const name of ["ScrollView", "FlatList", "SectionList", "VirtualizedList"]) {
  try {
    const Orig = RN[name] as React.ElementType | undefined;
    if (!Orig) continue;
    const Wrapped = React.forwardRef<unknown, Record<string, unknown>>(function ScrollDefaults(props, ref) {
      return React.createElement(Orig, { ...DEFAULTS, ...props, ref });
    });
    Wrapped.displayName = name;
    Object.defineProperty(RN, name, { get: () => Wrapped, configurable: true, enumerable: true });
  } catch { /* لو الباتش فشل نكمّل بالسلوك الافتراضي */ }
}
