import { useCallback, useRef, useState, type ReactElement } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import * as LocalAuthentication from "expo-local-authentication";
import { designedAlert } from "@/lib/dialog";
import { hasPin } from "@/lib/app-pin";
import { PinEntry } from "@/components/pin-lock";

/** فتح محادثة مقفولة: بصمة/رمز الجهاز الأول، ولو فشلت أو اتلغت وفيه PIN للتطبيق نطلب الـPIN. */
export function useChatUnlock(): { unlock: (title: string) => Promise<boolean>; element: ReactElement } {
  const [title, setTitle] = useState<string | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const unlock = useCallback(async (promptTitle: string) => {
    try {
      const hw = await LocalAuthentication.hasHardwareAsync().catch(() => false) && await LocalAuthentication.isEnrolledAsync().catch(() => false);
      if (!hw) throw new Error("no-bio");
      const r = await LocalAuthentication.authenticateAsync({ promptMessage: promptTitle, cancelLabel: "استخدم الـPIN", fallbackLabel: "استخدم رمز الجهاز", disableDeviceFallback: false });
      if (r.success) return true;
    } catch { /* نكمّل للـPIN */ }
    if (!(await hasPin())) { designedAlert("اعمل PIN الأول", "الجهاز ده مفيهوش بصمة. افتح الرسائل > القفل واعمل رمز PIN عشان تفتح المحادثات المقفولة."); return false; }
    return new Promise<boolean>((res) => { resolver.current = res; setTitle(promptTitle); });
  }, []);
  const done = (ok: boolean) => { setTitle(null); resolver.current?.(ok); resolver.current = null; };
  const element = (
    <Modal visible={title !== null} transparent animationType="fade" onRequestClose={() => done(false)}>
      <View style={s.back}>
        <View style={s.card}>
          <Text style={s.title}>{title}</Text>
          <Text style={s.sub}>اكتب رمز PIN بتاع ونس</Text>
          <PinEntry onOk={() => done(true)} />
          <Pressable onPress={() => done(false)} style={s.cancel}><Text style={s.cancelTx}>إلغاء</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
  return { unlock, element };
}
const s = StyleSheet.create({
  back: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 340, backgroundColor: "#1B1B1F", borderRadius: 20, borderWidth: 1, borderColor: "#333", padding: 20, alignItems: "center" },
  title: { color: "#FFF", fontSize: 17, fontWeight: "800", textAlign: "center" },
  sub: { color: "#AAA", fontSize: 13, marginTop: 6, textAlign: "center" },
  cancel: { marginTop: 14, padding: 10 },
  cancelTx: { color: "#AAA", fontSize: 14 },
});
