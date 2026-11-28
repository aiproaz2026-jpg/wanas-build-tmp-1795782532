import React, { useState } from "react";
import { Alert, Image, PanResponder, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { StorySheetPicker } from "@/components/story-sticker-sheet";
import type { FavItem } from "@/lib/sticker-data";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import type { GestureResponderHandlers } from "react-native";
import { colors } from "@/constants/wanas";
import { MentionSuggest, type MentionUser } from "@/components/mention-suggest";
import { STORY_FILTERS, filterOverlay } from "@/components/story-filters";
import { themedStyles } from "@/lib/theme-runtime";

/**
 * طبقات القصة زي إنستجرام:
 * text (كتابة بلون وحجم) · draw (رسم بالإصبع) · sticker (ملصق) · question (سؤال) · mention (منشن)
 * كل طبقة بتتحفظ في `stories.overlays` كـ JSON وبترجع للمكوّن الأب عند النشر.
 */
export type StoryOverlay =
  | { type: "text"; id: string; text: string; color: string; x: number; y: number; size: number }
  | { type: "sticker"; id: string; emoji: string; x: number; y: number; size: number }
  | { type: "image"; id: string; url: string; x: number; y: number; size: number; round?: boolean }
  | { type: "link"; id: string; url: string; label: string; x: number; y: number }
  | { type: "question"; id: string; prompt: string; x: number; y: number }
  | { type: "mention"; id: string; username: string; display_name: string | null; x: number; y: number }
  | { type: "draw"; id: string; color: string; width: number; points: { x: number; y: number }[] };

const TEXT_COLORS = ["#FFFFFF", "#F2C85B", "#ED5565", "#6ECF9B", "#7AB8FF", "#000000", "#FF9F43", "#C084FC"];
const STICKERS = ["😀", "😂", "🥰", "😎", "🔥", "✨", "💛", "🌙", "🎉", "☕", "🌸", "🏆", "📸", "🎧", "⚡", "💬", "❤️", "🌞", "🎈", "🍀"];
const DRAW_COLORS = ["#FFFFFF", "#F2C85B", "#ED5565", "#6ECF9B", "#7AB8FF", "#000000"];

export { STORY_FILTERS, filterOverlay } from "@/components/story-filters";
let seq = 0;
const nid = () => `ov-${Date.now()}-${seq++}`;

/** هندلرز الرسم — بره الكومبوننت عشان القيم تتقرأ من الـ refs وقت الرسم نفسه. */
function panHandlersRef(
  setCurrent: React.Dispatch<React.SetStateAction<{ x: number; y: number }[]>>,
  setOverlays: (next: StoryOverlay[] | ((prev: StoryOverlay[]) => StoryOverlay[])) => void,
  drawRef: React.MutableRefObject<{ color: string; width: number }>,
) {
  return PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => setCurrent([{ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }]),
    onPanResponderMove: (e) => setCurrent((p) => [...p, { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }]),
    onPanResponderRelease: () => {
      setCurrent((pts) => {
        if (pts.length > 1) {
          const { color, width } = drawRef.current;
          setOverlays((prev) => [...prev, { type: "draw", id: nid(), color, width, points: pts }]);
        }
        return [];
      });
    },
  }).panHandlers;
}
export function StoryEditor({
  overlays,
  setOverlays,
  onMention,
  musicTitle,
  filter,
  setFilter,
  onMusic,
  onEffects,
}: {
  overlays: StoryOverlay[];
  setOverlays: (next: StoryOverlay[] | ((prev: StoryOverlay[]) => StoryOverlay[])) => void;
  /** بيتنادى لما حد يختار منشن — الأب بيبعتله إشعار */
  onMention?: (u: MentionUser) => void;
  /** اسم المقطع المختار من مكتبة الموسيقى (بيظهر زي ستوري إنستجرام) */
  musicTitle?: string | null;
  /** فلتر بصري للقصة (طبقة لون حقيقية فوق الصورة) */
  filter?: string | null;
  setFilter?: (f: string | null) => void;
  /** فتح مكتبة الموسيقى (الأب بيمتلكها) */
  onMusic?: () => void;
  /** فتح شريط التأثيرات (الأب بيمتلكه) */
  onEffects?: () => void;
}) {
  const [tool, setTool] = useState<null | "text" | "draw" | "sticker" | "question" | "mention" | "filter" | "link">(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [layer, setLayer] = useState({ w: 1, h: 1 });
  const [textDraft, setTextDraft] = useState("");
  const [textColor, setTextColor] = useState(TEXT_COLORS[0]);
  const [textSize, setTextSize] = useState(24);
  const [questionDraft, setQuestionDraft] = useState("");
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[1]);
  const [drawWidth, setDrawWidth] = useState(4);
  const [current, setCurrent] = useState<{ x: number; y: number }[]>([]);
  const [mentionQuery, setMentionQuery] = useState("");

  const drawRef = React.useRef({ color: DRAW_COLORS[1], width: 4 });
  const handlersRef = React.useRef<ReturnType<typeof panHandlersRef> | null>(null);
  React.useEffect(() => {
    if (!handlersRef.current) handlersRef.current = panHandlersRef(setCurrent, setOverlays, drawRef);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // اللون والعرض بياخدوا قيمتهم وقت إنشاء الطبقة نفسها (مفيش refs في الرندر)

  function addText() {
    const value = textDraft.trim();
    if (!value) return;
    setOverlays((prev) => [...prev, { type: "text", id: nid(), text: value, color: textColor, size: textSize, x: 0.5, y: 0.5 }]);
    setTextDraft("");
    setTool(null);
  }
  function addQuestion() {
    const value = questionDraft.trim();
    if (!value) return;
    setOverlays((prev) => [...prev, { type: "question", id: nid(), prompt: value, x: 0.5, y: 0.3 }]);
    setQuestionDraft("");
    setTool(null);
  }
  function addSticker(emoji: string) {
    setOverlays((prev) => [...prev, { type: "sticker", id: nid(), emoji, size: 56, x: 0.4, y: 0.45 }]);
    setTool(null);
  }
  function addFromSheet(item: FavItem) {
    if (item.kind === "emoji") addSticker(item.emoji);
    else setOverlays((prev) => [...prev, { type: "image", id: nid(), url: item.url, size: 110, x: 0.3, y: 0.4, round: false }]);
  }
  function addLink() {
    let url = linkUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    setOverlays((prev) => [...prev, { type: "link", id: nid(), url, label: linkLabel.trim() || url.replace(/^https?:\/\//i, "").slice(0, 28), x: 0.3, y: 0.7 }]);
    setLinkUrl("");
    setLinkLabel("");
    setTool(null);
  }
  const moveOverlay = (id: string, x: number, y: number) => setOverlays((prev) => prev.map((o) => (o.id === id && "x" in o ? { ...o, x: Math.max(0, Math.min(0.92, x)), y: Math.max(0, Math.min(0.94, y)) } : o)));
  const bumpSize = (id: string) =>
    setOverlays((prev) => prev.map((o) => {
      if (o.id !== id) return o;
      if (o.type === "sticker") return { ...o, size: o.size >= 120 ? 36 : o.size + 22 };
      if (o.type === "image") return { ...o, size: o.size >= 240 ? 70 : o.size + 40 };
      if (o.type === "text") return { ...o, size: o.size >= 56 ? 18 : o.size + 8 };
      return o;
    }));
  function addMention(u: MentionUser) {
    setOverlays((prev) => [...prev, { type: "mention", id: nid(), username: u.username, display_name: u.display_name, x: 0.5, y: 0.42 }]);
    onMention?.(u);
    setMentionQuery("");
    setTool(null);
  }
  function removeOverlay(id: string) {
    setOverlays((prev) => prev.filter((o) => o.id !== id));
  }

  return (
    <View style={styles.wrap}>
      {/* معاينة الطبقات فوق الصورة */}
      <View style={styles.overlayLayer} pointerEvents="box-none" onLayout={(e) => setLayer({ w: e.nativeEvent.layout.width || 1, h: e.nativeEvent.layout.height || 1 })}>
        {overlays.map((o) => {
          if (o.type === "text") {
            return (
              <Draggable key={o.id} o={o} layer={layer} onMove={moveOverlay} onTap={() => bumpSize(o.id)} onLongPress={() => removeOverlay(o.id)}>
                <Text style={{ color: o.color, fontSize: o.size, fontWeight: "900", textAlign: "center", textShadowColor: "#0008", textShadowRadius: 4 }}>{o.text}</Text>
              </Draggable>
            );
          }
          if (o.type === "sticker") {
            return (
              <Draggable key={o.id} o={o} layer={layer} onMove={moveOverlay} onTap={() => bumpSize(o.id)} onLongPress={() => removeOverlay(o.id)}>
                <Text style={{ fontSize: o.size }}>{o.emoji}</Text>
              </Draggable>
            );
          }
          if (o.type === "image") {
            return (
              <Draggable key={o.id} o={o} layer={layer} onMove={moveOverlay} onTap={() => bumpSize(o.id)} onLongPress={() => removeOverlay(o.id)}>
                <Image source={{ uri: o.url }} style={{ width: o.size, height: o.size, borderRadius: o.round ? o.size / 2 : 14 }} resizeMode="contain" />
              </Draggable>
            );
          }
          if (o.type === "link") {
            return (
              <Draggable key={o.id} o={o} layer={layer} onMove={moveOverlay} onTap={() => undefined} onLongPress={() => removeOverlay(o.id)}>
                <View style={styles.linkChip}>
                  <Ionicons name="link" size={14} color={colors.ink} />
                  <Text numberOfLines={1} style={styles.linkText}>{o.label}</Text>
                </View>
              </Draggable>
            );
          }
          if (o.type === "question") {
            return (
              <Pressable key={o.id} onLongPress={() => removeOverlay(o.id)} style={[styles.abs, styles.questionCard, { left: `${o.x * 100 - 40}%`, top: `${o.y * 100}%` }]}>
                <Text style={styles.questionText}>{o.prompt}</Text>
                <Text style={styles.questionHint}>اكتب إجابتك…</Text>
              </Pressable>
            );
          }
          if (o.type === "mention") {
            return (
              <Pressable key={o.id} onLongPress={() => removeOverlay(o.id)} style={[styles.abs, styles.mentionChip, { left: `${o.x * 100 - 20}%`, top: `${o.y * 100}%` }]}>
                <Ionicons name="at" size={13} color={colors.ink} />
                <Text style={styles.mentionChipText}>{o.username}</Text>
              </Pressable>
            );
          }
          return null;
        })}
        {/* طبقة الرسم */}
        <DrawLayer
          active={tool === "draw"}
          handlersRef={handlersRef}
          overlays={overlays}
          live={current}
          color={drawColor}
          width={drawWidth}
        />
      </View>

      {!!musicTitle && (
        <View style={styles.musicChip}>
          <Ionicons name="musical-notes" size={12} color={colors.ink} />
          <Text numberOfLines={1} style={styles.musicChipText}>{musicTitle}</Text>
        </View>
      )}
      {/* شريط الأدوات: أيقونات دائرية زي فيسبوك */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.toolbar}>
        <Tool icon="musical-notes" label="موسيقى" active={!!musicTitle} onPress={() => onMusic?.()} />
        <Tool icon="happy" label="ملصقات" active={tool === "sticker"} onPress={() => setTool(tool === "sticker" ? null : "sticker")} />
        <Tool icon="text" label="نص" active={tool === "text"} onPress={() => setTool(tool === "text" ? null : "text")} />
        {!!onEffects && <Tool icon="color-wand" label="تأثيرات" active={!!filter} onPress={() => onEffects()} />}
        <Tool icon="at" label="ذكر" active={tool === "mention"} onPress={() => setTool(tool === "mention" ? null : "mention")} />
        <Tool icon="link" label="رابط" active={tool === "link"} onPress={() => setTool(tool === "link" ? null : "link")} />
        <Tool icon="brush" label="رسم" active={tool === "draw"} onPress={() => setTool(tool === "draw" ? null : "draw")} />
        <Tool icon="help-circle" label="سؤال" active={tool === "question"} onPress={() => setTool(tool === "question" ? null : "question")} />
        {overlays.length > 0 && (
          <Tool icon="trash" label="مسح الكل" active={false} onPress={() => Alert.alert("تمسح الطبقات؟", "هتتشال كل الكتابة والرسم والملصقات.", [{ text: "إلغاء", style: "cancel" }, { text: "امسح", style: "destructive", onPress: () => setOverlays([]) }])} />
        )}
      </ScrollView>
      <Text style={styles.hint}>اسحب أي عنصر لتحريكه · اضغط لتكبيره · ضغطة طويلة لحذفه</Text>

      {tool === "text" && (
        <View style={styles.panel}>
          <TextInput value={textDraft} onChangeText={setTextDraft} placeholder="اكتب حاجة على القصة…" placeholderTextColor={colors.muted} style={styles.input} multiline />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {TEXT_COLORS.map((c) => (
              <Pressable key={c} onPress={() => setTextColor(c)} style={[styles.swatch, { backgroundColor: c }, textColor === c && styles.swatchOn]} />
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {[18, 24, 30, 38].map((s) => (
              <Pressable key={s} onPress={() => setTextSize(s)} style={[styles.sizeChip, textSize === s && styles.sizeChipOn]}>
                <Text style={styles.sizeText}>{s}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Pressable style={styles.apply} onPress={addText}>
            <Text style={styles.applyText}>ضيف الكتابة</Text>
          </Pressable>
        </View>
      )}

      {tool === "draw" && (
        <View style={styles.panel}>
          <Text style={styles.panelHint}>ارسم بإصبعك على الصورة</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {DRAW_COLORS.map((c) => (
              <Pressable key={c} onPress={() => { setDrawColor(c); drawRef.current.color = c; }} style={[styles.swatch, { backgroundColor: c }, drawColor === c && styles.swatchOn]} />
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {[2, 4, 7, 11].map((w) => (
              <Pressable key={w} onPress={() => { setDrawWidth(w); drawRef.current.width = w; }} style={[styles.sizeChip, drawWidth === w && styles.sizeChipOn]}>
                <View style={{ width: w * 2, height: w * 2, borderRadius: w, backgroundColor: drawColor }} />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      <StorySheetPicker visible={tool === "sticker"} onClose={() => setTool(null)} onPick={addFromSheet} />

      {tool === "link" && (
        <View style={styles.panel}>
          <TextInput value={linkUrl} onChangeText={setLinkUrl} placeholder="الرابط (https://…)" placeholderTextColor={colors.muted} style={styles.input} autoCapitalize="none" keyboardType="url" />
          <TextInput value={linkLabel} onChangeText={setLinkLabel} placeholder="الكلمة اللي تظهر (اختياري)" placeholderTextColor={colors.muted} style={styles.input} />
          <Pressable style={styles.apply} onPress={addLink}>
            <Text style={styles.applyText}>ضيف الرابط</Text>
          </Pressable>
        </View>
      )}

      {tool === "question" && (
        <View style={styles.panel}>
          <TextInput value={questionDraft} onChangeText={setQuestionDraft} placeholder="اكتب سؤالك للناس…" placeholderTextColor={colors.muted} style={styles.input} />
          <Pressable style={styles.apply} onPress={addQuestion}>
            <Text style={styles.applyText}>ضيف السؤال</Text>
          </Pressable>
        </View>
      )}

      {tool === "filter" && (
        <View style={styles.panel}>
          <Text style={styles.panelHint}>اختار فلتر للقصة</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {STORY_FILTERS.map((f) => (
              <Pressable
                key={f.key}
                onPress={() => setFilter?.(f.key === "none" ? null : f.key)}
                style={[styles.filterSwatch, { backgroundColor: f.swatch }, (filter ?? "none") === f.key && styles.swatchOn]}
              >
                <Text style={styles.filterLabel}>{f.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      {tool === "mention" && (
        <View style={styles.panel}>
          <MentionSuggest query={mentionQuery} visible title="اعمل منشن لحد في القصة" onPick={addMention} />
          <TextInput value={mentionQuery} onChangeText={setMentionQuery} placeholder="اكتب اسم أو اختار حرف…" placeholderTextColor={colors.muted} style={styles.input} autoCapitalize="none" />
        </View>
      )}
    </View>
  );
}

/** طبقة الرسم — بتاخد الهاندلرز من ref جوه event handler بدل الرندر. */
function DrawLayer({
  active,
  handlersRef,
  overlays,
  live,
  color,
  width,
}: {
  active: boolean;
  handlersRef: React.RefObject<GestureResponderHandlers | null>;
  overlays: StoryOverlay[];
  live: { x: number; y: number }[];
  color: string;
  width: number;
}) {
  const [handlers, setHandlers] = useState<GestureResponderHandlers | null>(null);
  React.useEffect(() => {
    setHandlers(handlersRef.current);
  }, [handlersRef, active]);
  return (
    <View style={StyleSheet.absoluteFill} {...(active && handlers ? handlers : {})}>
      <DrawPaths overlays={overlays} live={live} color={color} width={width} />
    </View>
  );
}

function DrawPaths({ overlays, live, color, width }: { overlays: StoryOverlay[]; live: { x: number; y: number }[]; color: string; width: number }) {
  const draws = overlays.filter((o): o is Extract<StoryOverlay, { type: "draw" }> => o.type === "draw");
  const segments = (pts: { x: number; y: number }[], c: string, w: number, key: string) =>
    pts.slice(1).map((p, i) => {
      const prev = pts[i];
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      return (
        <View
          key={`${key}-${i}`}
          style={{
            position: "absolute",
            left: prev.x,
            top: prev.y,
            width: len,
            height: w,
            borderRadius: w / 2,
            backgroundColor: c,
            transform: [{ rotate: `${angle}deg` }],
            transformOrigin: "left center",
          }}
        />
      );
    });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {draws.map((d) => segments(d.points, d.color, d.width, d.id))}
      {live.length > 1 && segments(live, color, width, "live")}
    </View>
  );
}

function Tool({ icon, label, active, onPress }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.toolWrap} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[styles.toolCircle, active && styles.toolOn]}>
        <Ionicons name={icon} size={24} color={active ? colors.ink : "#FFFFFF"} />
      </View>
      <Text style={[styles.toolLabel, active && { color: colors.goldText, fontWeight: "bold" }]}>{label}</Text>
    </Pressable>
  );
}

/** عنصر قابل للسحب (إحداثياته نسبة من الطبقة). */
function Draggable({ o, layer, onMove, onTap, onLongPress, children }: { o: { id: string; x: number; y: number }; layer: { w: number; h: number }; onMove: (id: string, x: number, y: number) => void; onTap: () => void; onLongPress: () => void; children: React.ReactNode }) {
  const [d, setD] = useState({ dx: 0, dy: 0 });
  const start = React.useRef({ t: 0 });
  const live = React.useRef({ o, layer, onMove, onTap, onLongPress });
  live.current = { o, layer, onMove, onTap, onLongPress };
  const pan = React.useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { start.current.t = Date.now(); },
    onPanResponderMove: (_e, g) => setD({ dx: g.dx, dy: g.dy }),
    onPanResponderRelease: (_e, g) => {
      const { o: cur, layer: L } = live.current;
      const moved = Math.abs(g.dx) + Math.abs(g.dy);
      const held = Date.now() - start.current.t;
      setD({ dx: 0, dy: 0 });
      if (moved < 8) { if (held > 450) live.current.onLongPress(); else live.current.onTap(); return; }
      live.current.onMove(cur.id, cur.x + g.dx / L.w, cur.y + g.dy / L.h);
    },
    onPanResponderTerminate: () => setD({ dx: 0, dy: 0 }),
  }), []);
  return (
    <View {...pan.panHandlers} style={[styles.abs, { left: `${o.x * 100}%`, top: `${o.y * 100}%`, transform: [{ translateX: d.dx }, { translateY: d.dy }] }]}>
      {children}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  wrap: { gap: 10 },
  filterPreview: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  overlayLayer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 2 },
  abs: { position: "absolute" },
  questionCard: { backgroundColor: "#FFFFFFEE", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, minWidth: 160 },
  questionText: { color: "#111", fontSize: 14, fontWeight: "800", textAlign: "center" },
  questionHint: { color: "#777", fontSize: 11, textAlign: "center", marginTop: 3 },
  mentionChip: { flexDirection: "row-reverse", alignItems: "center", gap: 3, backgroundColor: colors.gold, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  mentionChipText: { color: colors.ink, fontSize: 12, fontWeight: "800" },
  musicChip: { flexDirection: "row-reverse", alignItems: "center", gap: 5, alignSelf: "flex-end", backgroundColor: colors.gold, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 4, maxWidth: "70%" },
  musicChipText: { color: colors.ink, fontSize: 11, fontWeight: "700", maxWidth: 170 },
  toolbar: { flexDirection: "row-reverse", gap: 14, paddingHorizontal: 4, paddingVertical: 4 },
  toolWrap: { alignItems: "center", gap: 4, width: 58 },
  toolCircle: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "#2B2B34", borderWidth: 1, borderColor: "rgba(255,255,255,0.22)" },
  hint: { color: colors.muted, fontSize: 10.5, textAlign: "center" },
  linkChip: { flexDirection: "row-reverse", alignItems: "center", gap: 5, backgroundColor: "#FFFFFFF2", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, maxWidth: 220 },
  linkText: { color: colors.ink, fontSize: 13, fontWeight: "800", maxWidth: 170 },
  tool: { flexDirection: "row-reverse", alignItems: "center", gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 9, paddingVertical: 6, backgroundColor: colors.surface },
  toolOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  toolLabel: { color: colors.text, fontSize: 10.5 },
  panel: { gap: 8, backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 10 },
  panelHint: { color: colors.muted, fontSize: 11, textAlign: "right" },
  input: { color: colors.text, fontSize: 13, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, textAlign: "right", minHeight: 40 },
  row: { flexDirection: "row-reverse", gap: 8, paddingVertical: 2 },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: "transparent" },
  swatchOn: { borderColor: colors.goldText },
  filterSwatch: { width: 62, height: 44, borderRadius: 10, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  filterLabel: { color: "#fff", fontSize: 10, fontWeight: "800", textShadowColor: "#000", textShadowRadius: 3 },
  sizeChip: { minWidth: 32, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  sizeChipOn: { borderColor: colors.goldText },
  sizeText: { color: colors.text, fontSize: 11 },
  stickerBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" },
  apply: { backgroundColor: colors.gold, borderRadius: 12, alignItems: "center", paddingVertical: 9 },
  applyText: { color: colors.ink, fontSize: 12.5, fontWeight: "800" },
}));
