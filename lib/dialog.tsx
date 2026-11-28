import React, { useEffect, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Alert, Modal, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { friendlyMessage } from "@/lib/errors";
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
  queue = [...queue, { id: ++seq, title: String(title ?? ""), message: typeof message === "string" ? friendlyMessage(message) : undefined, buttons: list, cancelable: options?.cancelable ?? list.some((b) => b.style === "cancel"), onDismiss: options?.onDismiss }];
  emit();
}

type Snack = { id: number; text: string; actionLabel?: string; onAction?: () => void; ms: number };
let snack: Snack | null = null;
/** سناك بار ونس (بدل Toast النظام): نص قصير + زر إجراء اختياري زي «تراجع». */
export function showSnack(text: string, opts?: { actionLabel?: string; onAction?: () => void; ms?: number }) {
  snack = { id: ++seq, text, actionLabel: opts?.actionLabel, onAction: opts?.onAction, ms: opts?.ms ?? (opts?.actionLabel ? 6000 : 2200) };
  emit();
}

function SnackBar() {
  const insets = useSafeAreaInsets();
  const cur = snack;
  const idRef = useRef(0);
  useEffect(() => {
    if (!cur || idRef.current === cur.id) return;
    idRef.current = cur.id;
    const id = cur.id;
    const t = setTimeout(() => {
      if (snack && snack.id === id) { snack = null; emit(); }
    }, cur.ms);
    return () => clearTimeout(t);
  }, [cur]);
  if (!cur) return null;
  return (
    <View pointerEvents="box-none" style={[styles.snackWrap, { bottom: Math.max(insets.bottom, 8) + 88 }]}>
      <View style={styles.snack} accessibilityLiveRegion="polite">
        <Ionicons name="checkmark-circle" size={20} color={colors.goldText} />
        <Text style={styles.snackTx} numberOfLines={2}>{cur.text}</Text>
        {cur.actionLabel ? (
          <Pressable onPress={() => { const a = cur.onAction; snack = null; emit(); a?.(); }} hitSlop={10} style={styles.snackBtn}>
            <Text style={styles.snackBtnTx}>{cur.actionLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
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
  if (!cur) return <SnackBar />;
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
    <>
    <SnackBar />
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
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center", padding: 26 },
    card: { width: "100%", maxWidth: 380, backgroundColor: colors.surface, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, padding: 20, gap: 8, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 24 },
    title: { color: colors.text, fontSize: 18, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    msg: { color: colors.muted, fontSize: 14, lineHeight: 22, fontFamily: "Cairo_400Regular", textAlign: "right" },
    snackWrap: { position: "absolute", left: 14, right: 14, alignItems: "center", zIndex: 9999, elevation: 30 },
    snack: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderColor: colors.gold, borderWidth: 1, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 14, maxWidth: 420, shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 12 },
    snackTx: { color: colors.text, fontSize: 14, fontFamily: "Cairo_600SemiBold", textAlign: "right", flexShrink: 1 },
    snackBtn: { backgroundColor: colors.gold, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 5 },
    snackBtnTx: { color: colors.ink, fontSize: 13, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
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
