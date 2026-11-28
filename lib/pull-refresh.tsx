import React, { useRef, useState } from "react";
import { RefreshControl } from "@/components/sound-refresh-control";
import { colors } from "@/constants/wanas";

/**
 * سحب للتحديث بنفس شكل وصوت الرئيسية: انشر `{...pull}` على أي ScrollView/FlatList.
 * بيستنى دالة التحميل تخلص وبعدين يقفل الدوّارة (حتى لو فشلت).
 */
export function usePullRefresh(fn: () => unknown) {
  const [refreshing, setRefreshing] = useState(false);
  const ref = useRef(fn);
  ref.current = fn;
  return {
    refreshControl: (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          Promise.resolve()
            .then(() => ref.current())
            .catch(() => undefined)
            .finally(() => setRefreshing(false));
        }}
        tintColor={colors.goldText}
        colors={[colors.gold]}
        progressBackgroundColor={colors.surface}
      />
    ),
  };
}
