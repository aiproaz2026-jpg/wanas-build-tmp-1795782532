import * as Clipboard from "expo-clipboard";
import { Alert, Platform, ToastAndroid } from "react-native";
import { playUiSound } from "@/lib/ui-sounds";

/** نسخ نص للحافظة + صوت ونس + رسالة تأكيد قصيرة. */
export async function copyText(text: string | null | undefined): Promise<boolean> {
  const t = (text ?? "").trim();
  if (!t) return false;
  try {
    await Clipboard.setStringAsync(t);
  } catch {
    return false;
  }
  playUiSound("done");
  if (Platform.OS === "android") ToastAndroid.show("اتنسخ النص ✓", ToastAndroid.SHORT);
  else Alert.alert("اتنسخ النص ✓");
  return true;
}
