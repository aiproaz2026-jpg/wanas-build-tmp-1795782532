import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { colors } from "@/constants/wanas";
import { errorMessage } from "@/lib/errors";
import { remixStatus, requestRemix, type RemixStatus } from "@/lib/remix";
import { themedStyles } from "@/lib/theme-runtime";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const STATUS_HINT: Record<RemixStatus, string> = {
  self: "ده فيديوك",
  none: "صاحب الفيديو لازم يوافق (أو موافقة تلقائية لو مفعّلها)",
  pending: "طلبك مستني موافقة صاحب الفيديو",
  approved: "اتوافق عليه، تقدر تكمّل",
  declined: "صاحب الفيديو رفض الطلب",
  disabled: "صاحب الفيديو قافل الريميكس",
  blocked: "مش متاح بينكم",
  missing: "الفيديو مش موجود",
  anon: "سجّل دخولك الأول",
};
const SHAPES = [
  { key: "stack", icon: "swap-vertical", title: "فوق وتحت", sub: "الأصل فوق وتصويرك تحت" },
  { key: "embed", icon: "link", title: "تضمين", sub: "كليبك جنب الأصل مع كريدت" },
] as const;

/** الريميكس كمسار من 4 خطوات: طلب الموافقة، الشكل، التصوير (بنفس الجودة بدون ضغط)، النشر مع كريدت. */
export function RemixSheet({ visible, postId, authorName, handle, title, onClose, demoStatus }: { visible: boolean; postId?: string; authorName?: string | null; handle?: string | null; title?: string | null; onClose: () => void; demoStatus?: RemixStatus }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [st, setSt] = useState<RemixStatus>(demoStatus ?? "none");
  const [shape, setShape] = useState<"stack" | "embed">("stack");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible || !postId || demoStatus) return;
    let on = true;
    void remixStatus(postId).then((r) => { if (on) setSt(r.status); }, () => undefined);
    return () => { on = false; };
  }, [visible, postId]);

  const ok = st === "approved";
  const stuck = st === "declined" || st === "disabled" || st === "blocked" || st === "missing" || st === "anon" || st === "self";
  const go = useCallback(async () => {
    if (!postId) return;
    if (ok) {
      onClose();
      router.push({ pathname: "/post/new", params: { remixOf: postId, remixName: authorName || handle || "ونس", remixHandle: handle ?? "", remixShape: shape } } as never);
      return;
    }
    setBusy(true);
    try {
      const r = await requestRemix(postId);
      setSt(r.status);
      if (r.status === "approved") return;
      if (r.status === "pending") Alert.alert("طلب الريميكس اتبعت", "أول ما صاحب الفيديو يوافق هيوصلك إشعار.");
    } catch (e) {
      Alert.alert("الطلب مش اتبعت", errorMessage(e));
    } finally { setBusy(false); }
  }, [postId, ok, shape, authorName, handle, onClose, router]);

  const state = (n: number): "done" | "now" | "todo" => {
    if (n === 1) return ok ? "done" : "now";
    if (!ok) return "todo";
    return n === 2 ? "now" : "todo";
  };
  const Step = ({ n, t, sub, last, children }: { n: number; t: string; sub?: string; last?: boolean; children?: React.ReactNode }) => {
    const s = state(n);
    return (
      <View style={styles.stepRow}>
        <View style={styles.rail}>
          <View style={[styles.dot, s === "done" && { backgroundColor: colors.green }, s === "now" && { backgroundColor: colors.gold }]}>
            {s === "done" ? <Ionicons name="checkmark" size={16} color="#fff" /> : <Text style={[styles.dotText, s === "now" && { color: colors.ink }]}>{n}</Text>}
          </View>
          {!last && <View style={styles.line} />}
        </View>
        <View style={{ flex: 1, paddingBottom: 14 }}>
          <Text style={styles.stepTitle}>{t}</Text>
          {!!sub && <Text style={styles.stepSub}>{sub}</Text>}
          {children}
        </View>
      </View>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.back} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(30, insets.bottom + 8) }]} onPress={() => undefined}>
          <View style={styles.grab} />
          <Text style={styles.head}>ريميكس</Text>
          <View style={styles.orig}>
            <View style={styles.thumb}><Ionicons name="play" size={18} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.origTitle} numberOfLines={1}>{title || "الفيديو الأصلي"}</Text>
              <Text style={styles.stepSub}>الأصل: {authorName || handle || "ونس"}</Text>
            </View>
          </View>
          <Step n={1} t="طلب الموافقة" sub={STATUS_HINT[st]} />
          <Step n={2} t="اختار الشكل">
            <View style={styles.shapes}>
              {SHAPES.map((s) => (
                <Pressable key={s.key} onPress={() => setShape(s.key)} style={[styles.shape, shape === s.key && styles.shapeOn]} accessibilityLabel={s.title}>
                  <Ionicons name={s.icon} size={22} color={colors.goldText} />
                  <Text style={styles.shapeT}>{s.title}</Text>
                  <Text style={styles.shapeS}>{s.sub}</Text>
                </Pressable>
              ))}
            </View>
          </Step>
          <Step n={3} t="صوّر أو اختار فيديوك" sub="بنفس الجودة الأصلية بدون ضغط" />
          <Step n={4} t="انشر الريميكس" sub="بيظهر باسمك مع كريدت لصاحب الأصل" last />
          <Pressable disabled={busy || stuck || st === "pending"} onPress={() => void go()} style={[styles.cta, (stuck || st === "pending") && { opacity: 0.45 }]}>
            {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.ctaT}>{ok ? "كمّل: اختار الشكل" : st === "pending" ? "مستني الموافقة" : stuck ? "مش متاح" : "ابعت طلب الموافقة"}</Text>}
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    back: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 30 },
    grab: { alignSelf: "center", width: 42, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 12 },
    head: { color: colors.text, fontFamily: "Cairo_800ExtraBold", fontSize: 18, textAlign: "right", marginBottom: 12 },
    orig: { flexDirection: "row-reverse", alignItems: "center", gap: 12, padding: 10, borderRadius: 18, backgroundColor: colors.surface2, marginBottom: 16 },
    thumb: { width: 48, height: 60, borderRadius: 12, backgroundColor: "#4b2a8a", alignItems: "center", justifyContent: "center" },
    origTitle: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 13.5, textAlign: "right" },
    stepRow: { flexDirection: "row-reverse", gap: 14 },
    rail: { alignItems: "center", width: 32 },
    dot: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface3, alignItems: "center", justifyContent: "center" },
    dotText: { color: colors.muted, fontFamily: "Cairo_700Bold", fontSize: 12 },
    line: { flex: 1, width: 2, backgroundColor: colors.border, marginVertical: 2 },
    stepTitle: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 14, textAlign: "right" },
    stepSub: { color: colors.muted, fontFamily: "Cairo_400Regular", fontSize: 11.5, textAlign: "right", lineHeight: 20 },
    shapes: { flexDirection: "row-reverse", gap: 8, marginTop: 8 },
    shape: { flex: 1, borderRadius: 18, padding: 10, alignItems: "center", backgroundColor: colors.surface2 },
    shapeOn: { backgroundColor: colors.goldSoft, borderWidth: 1.5, borderColor: colors.gold },
    shapeT: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 12.5, marginTop: 4 },
    shapeS: { color: colors.muted, fontFamily: "Cairo_400Regular", fontSize: 10.5, textAlign: "center" },
    cta: { height: 50, borderRadius: 25, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center", marginTop: 6 },
    ctaT: { color: colors.ink, fontFamily: "Cairo_800ExtraBold", fontSize: 15 },
  }),
);
