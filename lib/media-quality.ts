import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const KEY = "wanas-media-quality";

let defaultFullQuality = true; // قرار المستخدم: مفيش ضغط للميديا أبدًا
let overrideFullQuality: boolean | null = null;
let loaded = false;

function readStorage(): string | null {
  try {
    if (Platform.OS === "web") return typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    return null; // على الموبايل بنقرأ بـ SecureStore في loadMediaQuality
  } catch {
    return null;
  }
}

/** يقرأ الافتراضي المحفوظ (مرة واحدة عند التشغيل). */
export async function loadMediaQuality(): Promise<boolean> {
  if (loaded) return defaultFullQuality;
  try {
    if (Platform.OS === "web") {
      defaultFullQuality = readStorage() !== "light";
    } else {
      const stored = await SecureStore.getItemAsync(KEY);
      defaultFullQuality = stored !== "light";
    }
  } catch {
    defaultFullQuality = true;
  }
  loaded = true;
  return defaultFullQuality;
}

/** هل نرفع الجودة الأصلية من غير ضغط؟ (الاختيار اللحظي بيسبق الافتراضي) */
export function isFullQuality(): boolean {
  return overrideFullQuality ?? defaultFullQuality;
}

/** اختيار لحظي لمنشور واحد (زر «جودة أصلية» وقت النشر). */
export function setFullQualityOverride(value: boolean | null): void {
  overrideFullQuality = value;
}

/** الافتراضي من الإعدادات — بيتحفظ على الجهاز. */
export async function setDefaultFullQuality(value: boolean): Promise<void> {
  defaultFullQuality = value;
  overrideFullQuality = null;
  loaded = true;
  try {
    if (Platform.OS === "web") {
      if (typeof localStorage !== "undefined") localStorage.setItem(KEY, value ? "full" : "compressed");
    } else {
      await SecureStore.setItemAsync(KEY, value ? "full" : "compressed");
    }
  } catch {
    // الحفظ فشل — الاختيار بيفضل شغال في الجلسة الحالية
  }
}
