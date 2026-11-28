import { I18nManager } from "react-native";

/**
 * مكان أفقي "فيزيائي" مقاس من شمال الشاشة. في RTL الأصلي بيبدّل React Native خاصية left مع right،
 * فلو حسبنا المكان من إحداثيات اللمس (pageX) لازم نستخدم الدالة دي عشان الرسم يطابق اللمس.
 */
export function physLeft(x: number): { left: number } | { right: number } {
  return I18nManager.isRTL && I18nManager.doLeftAndRightSwapInRTL ? { right: x } : { left: x };
}
