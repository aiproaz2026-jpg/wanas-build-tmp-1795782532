import React, { useEffect, useState } from "react";
import { Alert, Modal, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";

/**
 * حوار ونس المصمّم: بيحل مكان صندوق النظام الرمادي (Alert.alert) في كل التطبيق.
 * نفس الاستدعاء القديم (عنوان، رسالة، أزرار)، بس بشكل ونس: كارت بحواف مدوّرة، خط Cairo، ألوان الثيم،
 * زر رئيسي ذهبي وزر خطر أحمر. الأزرار الكتير بتتعرض في عمود.
 */
type Btn = { text?: string; style?: "default" | "cancel" | "destructive"; onPress?: (value?: string) => void };
type Req = { id: number; title: string; message?: string; buttons: Btn[]; cancelable: boolean; onDismiss?: () => void };

let seq = 0;
let queue: Req[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function designedAlert(title: string, message?: string, buttons?: Btn[], options?: { cancelable?: boolean; onDismiss?: () => void }) {
  const list = buttons && buttons.length ? buttons : [{ text: "تمام" }];
  queue = [...queue, { id: ++seq, title: String(title ?? ""), message: typeof message === "string" ? message : undefined, buttons: list, cancelable: options?.cancelable ?? list.some((b) => b.style === "cancel"), onDismiss: options?.onDismiss }];
  emit();
}

// تركيب عالمي: أي Alert.alert في التطبيق يظهر بشكل ونس.
try {
  (Alert as unknown as { alert: typeof designedAlert }).alert = designedAlert;
} catch {
  /* لو فشل التركيب يفضل صندوق النظام */
}

export function DialogHost() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const cur = queue[0];
  if (!cur) return null;
  const close = (b?: Btn) => {
    queue = queue.filter((r) => r.id !== cur.id);
    emit();
    if (b) setTimeout(() => b.onPress?.(), 30);
    else setTimeout(() => cur.onDismiss?.(), 30);
  };
  const cancelBtn = cur.buttons.find((b) => b.style === "cancel");
  const others = cur.buttons.filter((b) => b !== cancelBtn);
  const ordered = cancelBtn ? [...others, cancelBtn] : others;
  const horizontal = ordered.length === 2;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => (cur.cancelable ? close(cancelBtn) : undefined)}>
      <Pressable style={styles.backdrop} onPress={() => (cur.cancelable ? close(cancelBtn) : undefined)} accessibilityLabel="إغلاق">
        <Pressable style={styles.card} onPress={() => undefined}>
          {cur.title ? <Text style={styles.title}>{cur.title}</Text> : null}
          {cur.message ? <Text style={styles.msg}>{cur.message}</Text> : null}
          <View style={[styles.btns, horizontal ? styles.btnsRow : null]}>
            {ordered.map((b, i) => {
              const primary = b.style !== "cancel" && b.style !== "destructive" && i === (cancelBtn ? 0 : ordered.length - 1) && !horizontal ? true : b.style !== "cancel" && b.style !== "destructive" && horizontal && i === 0;
              return (
                <Pressable
                  key={`${i}-${b.text}`}
                  onPress={() => close(b)}
                  style={[styles.btn, horizontal ? { flex: 1 } : null, b.style === "destructive" ? styles.btnDanger : b.style === "cancel" ? styles.btnGhost : primary ? styles.btnPrimary : styles.btnGhost]}
                >
                  <Text style={[styles.btnTx, b.style === "destructive" ? styles.txDanger : b.style === "cancel" ? styles.txGhost : primary ? styles.txPrimary : styles.txGhost]}>{b.text ?? "تمام"}</Text>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center", padding: 26 },
    card: { width: "100%", maxWidth: 380, backgroundColor: colors.surface, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, padding: 20, gap: 8, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 24 },
    title: { color: colors.text, fontSize: 18, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    msg: { color: colors.muted, fontSize: 14, lineHeight: 22, fontFamily: "Cairo_400Regular", textAlign: "right" },
    btns: { marginTop: 12, gap: 8 },
    btnsRow: { flexDirection: "row-reverse" },
    btn: { minHeight: 46, borderRadius: 15, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
    btnPrimary: { backgroundColor: colors.gold },
    btnGhost: { backgroundColor: colors.surface2 },
    btnDanger: { backgroundColor: "rgba(239,68,68,0.14)", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(239,68,68,0.5)" },
    btnTx: { fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    txPrimary: { color: colors.ink },
    txGhost: { color: colors.text },
    txDanger: { color: colors.red },
  })
);
