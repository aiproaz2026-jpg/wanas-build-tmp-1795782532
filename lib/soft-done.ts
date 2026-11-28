import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

/** تأكيد صامت لإجراء بسيط: اهتزاز خفيف بدل رسالة منبثقة (قاعدة: مفيش دايالوج بعد فعل بسيط). */
export function softDone() {
  if (Platform.OS === "web") return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}
