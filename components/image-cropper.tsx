import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, PanResponder, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import type { PickedMedia } from "@/lib/media";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * محرّر قص وتموضع للصورة الشخصية والغلاف (زي فيسبوك/إنستجرام):
 * سحب لتحريك الصورة، قرصة لتكبير/تصغير، أزرار تكبير وتدوير 90°، ومعاينة حيّة للشكل النهائي.
 * الأصل بيفضل بدقته الكاملة عند المستدعي؛ القص بيتخبّز في نسخة العرض بس (JPEG بأعلى جودة، من غير تصغير تحت المقاس المطلوب).
 */
export function ImageCropper({
  source,
  shape,
  onCancel,
  onDone,
}: {
  source: PickedMedia | null;
  shape: "circle" | "cover";
  onCancel: () => void;
  onDone: (cropped: PickedMedia) => void;
}) {
  const { width: sw } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const aspect = shape === "circle" ? 1 : 3;
  const FW = shape === "circle" ? Math.min(sw - 48, 320) : sw - 24;
  const FH = FW / aspect;

  const [uri, setUri] = useState<string | null>(null);
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
  const [scale, setScale] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);

  const st = useRef({ scale: 1, x: 0, y: 0, min: 1, iw: 1, ih: 1 });
  const g = useRef({ sx: 0, sy: 0, sScale: 1, d0: 0, pinching: false });

  function clamp(s: number, x: number, y: number) {
    const { iw, ih } = st.current;
    const maxX = Math.max(0, (iw * s - FW) / 2);
    const maxY = Math.max(0, (ih * s - FH) / 2);
    return { x: Math.max(-maxX, Math.min(maxX, x)), y: Math.max(-maxY, Math.min(maxY, y)) };
  }
  function apply(s: number, x: number, y: number) {
    const min = st.current.min;
    const ns = Math.max(min, Math.min(min * 8, s));
    const c = clamp(ns, x, y);
    st.current.scale = ns; st.current.x = c.x; st.current.y = c.y;
    setScale(ns); setOff(c);
  }

  function load(u: string) {
    Image.getSize(u, (w, h) => {
      st.current.iw = w; st.current.ih = h;
      st.current.min = Math.max(FW / w, FH / h);
      setUri(u); setDim({ w, h });
      st.current.scale = st.current.min; st.current.x = 0; st.current.y = 0;
      setScale(st.current.min); setOff({ x: 0, y: 0 });
    }, () => onCancel());
  }
  useEffect(() => {
    if (source) { setUri(null); setDim(null); load(source.uri); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source?.uri]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          g.current.sx = st.current.x; g.current.sy = st.current.y; g.current.sScale = st.current.scale;
          g.current.pinching = false;
          const t = e.nativeEvent.touches;
          if (t.length >= 2) { g.current.pinching = true; g.current.d0 = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY); }
        },
        onPanResponderMove: (e, gs) => {
          const t = e.nativeEvent.touches;
          if (t.length >= 2) {
            const d = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
            if (!g.current.pinching) { g.current.pinching = true; g.current.d0 = d; g.current.sScale = st.current.scale; }
            if (g.current.d0 > 0) apply(g.current.sScale * (d / g.current.d0), st.current.x, st.current.y);
          } else if (!g.current.pinching) {
            apply(st.current.scale, g.current.sx + gs.dx, g.current.sy + gs.dy);
          }
        },
        onPanResponderRelease: () => { g.current.pinching = false; },
        onPanResponderTerminate: () => { g.current.pinching = false; },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [FW, FH],
  );

  async function rotate() {
    if (!uri || busy) return;
    setBusy(true);
    try {
      const r = await manipulateAsync(uri, [{ rotate: 90 }], { compress: 1, format: SaveFormat.JPEG });
      load(r.uri);
    } finally { setBusy(false); }
  }

  async function confirm() {
    if (!uri || !dim || busy) return;
    setBusy(true);
    try {
      const { scale: s, x, y, iw, ih } = st.current;
      const cw = FW / s, ch = FH / s;
      const ox = Math.max(0, Math.min(iw - cw, iw / 2 - cw / 2 - x / s));
      const oy = Math.max(0, Math.min(ih - ch, ih / 2 - ch / 2 - y / s));
      const target = shape === "circle" ? 1080 : 1920;
      const outW = Math.min(Math.round(cw), target); // ما نكبّرش فوق دقة الأصل
      const actions: Parameters<typeof manipulateAsync>[1] = [{ crop: { originX: Math.round(ox), originY: Math.round(oy), width: Math.round(cw), height: Math.round(ch) } }];
      if (outW < Math.round(cw)) actions.push({ resize: { width: outW } });
      const r = await manipulateAsync(uri, actions, { compress: 1, format: SaveFormat.JPEG });
      onDone({ uri: r.uri, name: `${shape}-${Date.now()}.jpg`, mime: "image/jpeg", size: undefined, kind: "image" } as PickedMedia);
    } catch {
      onCancel();
    } finally { setBusy(false); }
  }

  const layer = (k: number, opacity = 1) =>
    uri && dim ? (
      <Image
        source={{ uri }}
        style={{
          position: "absolute",
          width: dim.w * scale * k,
          height: dim.h * scale * k,
          left: (FW * k) / 2 - (dim.w * scale * k) / 2 + off.x * k,
          top: (FH * k) / 2 - (dim.h * scale * k) / 2 + off.y * k,
          opacity,
        }}
        resizeMode="stretch"
      />
    ) : null;

  const PK = shape === "circle" ? 72 / FW : 160 / FW;
  const min = st.current.min;
  const zoomPct = Math.round((scale / (min || 1)) * 100);

  return (
    <Modal visible={!!source} animationType="slide" onRequestClose={onCancel}>
      <View style={[styles.root, { paddingTop: Math.max(44, insets.top + 10) }]}>
        <View style={styles.header}>
          <Pressable onPress={onCancel} hitSlop={10}><Text style={styles.hBtn}>إلغاء</Text></Pressable>
          <Text style={styles.hTitle}>{shape === "circle" ? "اضبط صورتك الشخصية" : "اضبط صورة الغلاف"}</Text>
          <Pressable onPress={() => void confirm()} hitSlop={10} disabled={busy || !uri}>
            {busy ? <ActivityIndicator color={colors.gold} /> : <Text style={[styles.hBtn, { color: colors.gold }]}>تم</Text>}
          </Pressable>
        </View>

        <View style={styles.stage} {...pan.panHandlers}>
          {!uri ? (
            <ActivityIndicator color={colors.gold} />
          ) : (
            <View style={{ width: FW, height: FH }}>
              <View style={[styles.dim, { width: sw, height: FH * 3, left: -(sw - FW) / 2, top: -FH }]} pointerEvents="none"><View style={{ position: "absolute", left: (sw - FW) / 2, top: FH, width: FW, height: FH }}>{layer(1, 0.35)}</View></View>
              <View style={[styles.clip, { width: FW, height: FH, borderRadius: shape === "circle" ? FW / 2 : 14 }]} pointerEvents="none">{layer(1)}</View>
              <View style={[styles.ring, { width: FW, height: FH, borderRadius: shape === "circle" ? FW / 2 : 14 }]} pointerEvents="none" />
            </View>
          )}
        </View>
        <Text style={styles.hint}>اسحب لتحريك الصورة · اقرص بصباعين للتكبير والتصغير</Text>

        <View style={styles.controls}>
          <Pressable onPress={() => apply(st.current.scale / 1.15, st.current.x, st.current.y)} style={styles.ctl} accessibilityLabel="تصغير"><Ionicons name="remove" size={22} color="#fff" /></Pressable>
          <View style={styles.zoomTrack}><View style={[styles.zoomFill, { width: `${Math.min(100, ((zoomPct - 100) / 700) * 100 + 4)}%` }]} /></View>
          <Pressable onPress={() => apply(st.current.scale * 1.15, st.current.x, st.current.y)} style={styles.ctl} accessibilityLabel="تكبير"><Ionicons name="add" size={22} color="#fff" /></Pressable>
          <Pressable onPress={() => void rotate()} style={styles.ctl} accessibilityLabel="تدوير"><Ionicons name="refresh" size={20} color="#fff" /></Pressable>
          <Pressable onPress={() => apply(st.current.min, 0, 0)} style={styles.ctl} accessibilityLabel="إعادة ضبط"><Ionicons name="contract-outline" size={20} color="#fff" /></Pressable>
        </View>

        <View style={[styles.previewRow, { paddingBottom: Math.max(28, insets.bottom + 8) }]}>
          <Text style={styles.pLabel}>هيظهر كده:</Text>
          <View style={[styles.pBox, { width: FW * PK, height: FH * PK, borderRadius: shape === "circle" ? (FW * PK) / 2 : 8 }]}>{layer(PK)}</View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000", paddingTop: 44 },
  header: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 10 },
  hTitle: { color: "#fff", fontFamily: "Cairo_700Bold", fontSize: 16 },
  hBtn: { color: "#fff", fontFamily: "Cairo_600SemiBold", fontSize: 16 },
  stage: { flex: 1, alignItems: "center", justifyContent: "center" },
  dim: { position: "absolute", overflow: "hidden" },
  clip: { position: "absolute", left: 0, top: 0, overflow: "hidden" },
  ring: { position: "absolute", left: 0, top: 0, borderWidth: 2, borderColor: "rgba(255,255,255,0.9)" },
  hint: { color: "rgba(255,255,255,0.65)", fontFamily: "Cairo_400Regular", fontSize: 12, textAlign: "center", paddingVertical: 6 },
  controls: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 10 },
  ctl: { width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" },
  zoomTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)", overflow: "hidden" },
  zoomFill: { height: 4, backgroundColor: "#F2C14E" },
  previewRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingBottom: 28 },
  pLabel: { color: "rgba(255,255,255,0.8)", fontFamily: "Cairo_600SemiBold", fontSize: 13 },
  pBox: { overflow: "hidden", backgroundColor: "#222", borderWidth: 1, borderColor: "rgba(255,255,255,0.3)" },
});
