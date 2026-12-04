import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

/**
 * طبقة عرض فوق التطبيق كله في نفس الويندو (بدل Modal بيفتح ويندو/Dialog جديدة).
 *
 * ليه؟ الـModal على أندرويد بيفتح نافذة منفصلة، والكيبورد (ime insets) بيروح للنافذة
 * اللي عليها الفوكس، فالشاشات اللي جوه Modal مابتوصللهاش قياس الكيبورد. الطبقة دي
 * بترسم جوه نفس شجرة التطبيق، فالقياس والـsafe-area بيشتغلوا زي أي شاشة عادية.
 */
type Entry = { key: number; node: React.ReactNode };

let seq = 0;
let entries: Entry[] = [];
const subs = new Set<() => void>();

function emit() {
  subs.forEach((fn) => fn());
}

/** بيعرض المحتوى فوق كل حاجة، وبيتحدّث مع كل render للمكوّن اللي جواه. */
export function RootOverlay({ children }: { children: React.ReactNode }) {
  const [entry] = useState<Entry>(() => ({ key: ++seq, node: children }));
  entry.node = children;
  useEffect(() => {
    entries = [...entries, entry];
    emit();
    return () => {
      entries = entries.filter((e) => e !== entry);
      emit();
    };
  }, [entry]);
  useEffect(() => {
    emit();
  });
  return null;
}

/** لازم يتحمّل مرة واحدة في جذر التطبيق (جوه SafeAreaProvider). */
export function RootOverlayHost() {
  const [, bump] = useState(0);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    subs.add(fn);
    return () => { subs.delete(fn); };
  }, []);
  if (!entries.length) return null;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {entries.map((e) => (
        <React.Fragment key={e.key}>{e.node}</React.Fragment>
      ))}
    </View>
  );
}
