import { useMediaVersion } from "@/lib/media";
import React, { useState } from "react";
import { AppIcon } from "@/components/app-icon";
import { Dimensions, Linking, Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "@/components/fast-image";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useVideoPlayer, VideoView } from "expo-video";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { colors } from "@/constants/wanas";
import { WanasVideo } from "@/components/wanas-video";
import { publicMediaUrl } from "@/lib/media";
import { autoplayAllowed, onNetworkChange, useMediaPrefs } from "@/lib/media-prefs";
import { mediaBox } from "@/lib/media-display";
import { createVideoPlayer } from "expo-video";
import { useFocusEffect } from "expo-router";
import { claimManual, dropVideo, reportVisibility, subscribeActive, videoEnded } from "@/lib/autoplay-registry";
import { themedStyles } from "@/lib/theme-runtime";

export type PostMediaProps = {
  /** المسار المخزّن في posts.media_url (مسار داخل bucket أو رابط كامل). */
  path: string | null | undefined;
  /** نسبة العرض÷الارتفاع الأصلية لو معروفة (من posts.media) — بتوفر قراءة المقاس. */
  aspect?: number | null;
  /** نوع المرفق المخزّن في posts.media_type: image · video · audio · file · pdf. */
  type: string | null | undefined;
  /** هل نشغّل الفيديو تلقائيًا (تبويب الفيديو)؟ */
  autoPlay?: boolean;
  /** لما المستخدم يدوس على الصورة: بنفتحها كاملة. لو مفيش، بيفتح صفحة التعليقات. */
  onPress?: () => void;
  /** الفيديو بقى في العرض النظيف (لمسة واحدة) — الكارت بيخفي بيه الكابشن وأزرار التفاعل. */
  onCleanChange?: (clean: boolean) => void;
  /** غلاف الفيديو (posts.music.vc) — بيظهر قبل التشغيل. */
  cover?: string | null;
  /** معرّف المنشور — لازم عشان أزرار المشغّل الكامل (تفاعل/تعليق/حفظ/ريمكس/تنزيل) تشتغل. */
  postId?: string | null;
  /** صاحب المنشور — بيكمّل شيت الخيارات لو الصف مش مقروء للحساب. */
  authorId?: string | null;
};

/** أبعاد الفيديو الأصلية (كاش على مستوى الموديول) — بتُقرأ مرة واحدة لكل رابط من غير تشغيل. */
const videoAspectCache = new Map<string, number>();
function useVideoAspect(url: string | null): number | null {
  const [aspect, setAspect] = React.useState<number | null>(() => (url ? videoAspectCache.get(url) ?? null : null));
  React.useEffect(() => {
    if (!url) return;
    const cached = videoAspectCache.get(url);
    if (cached) { setAspect(cached); return; }
    type Probe = { addListener?: (e: string, cb: (ev: unknown) => void) => { remove: () => void }; release?: () => void };
    let player: Probe | null = null;
    let sub: { remove: () => void } | null = null;
    const done = () => {
      try { sub?.remove(); } catch { /* اتشال خلاص */ }
      try { player?.release?.(); } catch { /* اتحرر خلاص */ }
    };
    try {
      player = createVideoPlayer(url) as unknown as Probe;
      sub = player?.addListener?.("sourceLoad", (ev: unknown) => {
        const tracks = (ev as { availableVideoTracks?: { size?: { width: number; height: number } }[] }).availableVideoTracks;
        const sz = tracks?.[0]?.size;
        if (sz && sz.width > 0 && sz.height > 0) {
          const a = sz.width / sz.height;
          videoAspectCache.set(url, a);
          setAspect(a);
        }
        done();
      }) ?? null;
    } catch { done(); }
    return done;
  }, [url]);
  return aspect;
}

let vidSeq = 0;
/**
 * مشغّل الفيديو داخل الكارت. مفيش مشغّل بيتبني غير لواحد بس في نفس الوقت (OOM في الملف/تبويب الفيديو):
 * - تشغيل تلقائي (لو مفعّل + واي فاي فقط لو مختار + مش توفير بيانات): الفيديو الأكثر ظهورًا بس بيشتغل كتم، والباقي غلاف.
 * - الضغط على الغلاف/الفيديو = تشغيل بالصوت (ولو كان تلقائي بيفتح الصوت)، وكبّر للشاشة الكاملة من زر ملء الشاشة.
 */
function VideoAttachment({
  url,
  cover,
  onCleanChange,
  postId,
  authorId,
}: {
  url: string;
  cover?: string | null;
  onCleanChange?: (clean: boolean) => void;
  postId?: string | null;
  authorId?: string | null;
}) {
  const idRef = React.useRef(`v${++vidSeq}`);
  const [boxW, setBoxW] = React.useState(Dimensions.get("window").width);
  const vAspect = useVideoAspect(url);
  const vBox = mediaBox(vAspect, boxW);
  const boxRef = React.useRef<View>(null);
  const prefs = useMediaPrefs();
  const [allowed, setAllowed] = React.useState(false);
  const [active, setActive] = React.useState(false);
  const [manual, setManual] = React.useState(false);
  const id = idRef.current;

  React.useEffect(() => {
    let alive = true;
    const check = () => { void autoplayAllowed(prefs).then((ok) => alive && setAllowed(ok)); };
    check();
    const off = onNetworkChange(check);
    return () => { alive = false; off(); };
  }, [prefs]);

  // خروج من الشاشة = نوقف التشغيل اليدوي ونحرر الصوت
  useFocusEffect(React.useCallback(() => () => { setManual(false); dropVideo(id); }, [id]));

  React.useEffect(() => subscribeActive((a) => setActive(a === id)), [id]);
  React.useEffect(() => () => dropVideo(id), [id]);

  React.useEffect(() => {
    if (!allowed && !manual) { dropVideo(id); return; }
    const h = Dimensions.get("window").height;
    const t = setInterval(() => {
      boxRef.current?.measureInWindow((_x, y, _w, ht) => {
        if (!ht) return;
        const vis = Math.max(0, Math.min(y + ht, h) - Math.max(y, 0)) / ht;
        if (manual && vis < 0.15) { setManual(false); dropVideo(id); return; }
        if (allowed) reportVisibility(id, vis);
      });
    }, 700);
    return () => clearInterval(t);
  }, [allowed, manual, id]);

  // لو مشغّل تاني خد الدور، نرجع للغلاف
  React.useEffect(() => { if (manual && !active) setManual(false); }, [manual, active]);

  const playing = manual || (allowed && active);
  const boxStyle = { width: "100%" as const, height: vBox.height, maxHeight: undefined };
  if (!playing) {
    return (
      <Pressable
        ref={boxRef as never}
        onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w && w !== boxW) setBoxW(w); }}
        style={[styles.videoBox, boxStyle]}
        onPress={() => { claimManual(id); setManual(true); }}
        accessibilityRole="button"
        accessibilityLabel="تشغيل الفيديو"
      >
        {cover ? <Image source={{ uri: cover }} style={styles.video} resizeMode={vBox.cropped ? "cover" : "contain"} /> : <View style={[styles.video, { backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border }]}><Ionicons name="videocam-outline" size={40} color={colors.goldText} /><Text style={{ color: colors.muted, fontSize: 12, fontFamily: "Cairo_700Bold", marginTop: 6 }}>اضغط لتشغيل الفيديو</Text></View>}
        <View style={{ position: "absolute", alignSelf: "center", top: "42%", width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="play" size={26} color="#fff" />
        </View>
      </Pressable>
    );
  }
  return (
    <View ref={boxRef} collapsable={false} style={boxStyle}>
      <WanasVideo url={url} postId={postId ?? undefined} authorId={authorId ?? undefined} autoPlay autoMuted={!manual} onEnd={() => videoEnded(id)} onCleanChange={onCleanChange} />
    </View>
  );
}

/** صورة المنشور: في توفير البيانات / الجودة الموفّرة بتتحمّل بضغطة («حمّل الأصلية»). */
function PhotoAttachment({ url, onPress, onFail, aspect: knownAspect }: { url: string; onPress?: () => void; onFail: () => void; aspect?: number | null }) {
  const prefs = useMediaPrefs();
  const [loadOriginal, setLoadOriginal] = useState(false);
  const lazy = (prefs.dataSaver || prefs.quality === "480") && !loadOriginal;
  // الصورة بنسبتها الحقيقية، وبس لو أطول من الريل بتتقص لحد ارتفاع الريل (والضغط بيفتحها كاملة)
  const [ratio, setRatio] = useState<number | null>(knownAspect ?? null);
  const [boxW, setBoxW] = useState(Dimensions.get("window").width);
  React.useEffect(() => {
    if (knownAspect) { setRatio(knownAspect); return; }
    let alive = true;
    Image.getSize(url, (w, h) => { if (alive && w > 0 && h > 0) setRatio(w / h); }, () => undefined);
    return () => { alive = false; };
  }, [url, knownAspect]);
  const box = mediaBox(ratio, boxW);
  if (lazy) {
    return (
      <Pressable onPress={() => setLoadOriginal(true)} style={[styles.image, { alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1, borderColor: colors.border }]} accessibilityLabel="حمّل الصورة الأصلية">
        <AppIcon name="camera" size={38} />
        <Text style={{ color: colors.text, fontSize: 13, fontFamily: "Cairo_700Bold" }}>اضغط لتحميل الصورة الأصلية</Text>
        <Text style={{ color: colors.muted, fontSize: 11 }}>توفير البيانات شغّال</Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="imagebutton"
      accessibilityLabel="افتح صورة المنشور"
      onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w && w !== boxW) setBoxW(w); }}
    >
      <Image
        source={{ uri: url }}
        style={[styles.image, { width: "100%", height: box.height, aspectRatio: undefined, maxHeight: undefined }]}
        resizeMode={box.cropped ? "cover" : "contain"}
        onError={onFail}
      />
    </Pressable>
  );
}

/** مشغّل الصوت (منشور صوتي / تسجيل مباشر). */
function AudioAttachment({ url }: { url: string }) {
  const player = useAudioPlayer({ uri: url });
  const status = useAudioPlayerStatus(player);
  const duration = Math.max(0, Math.round((status.duration ?? 0) - (status.currentTime ?? 0)));
  const mm = Math.floor(duration / 60);
  const ss = (duration % 60).toString().padStart(2, "0");
  return (
    <Pressable
      style={styles.audioBox}
      onPress={() => {
        if (status.playing) player.pause();
        else player.play();
      }}
      accessibilityRole="button"
      accessibilityLabel={status.playing ? "إيقاف الصوت" : "تشغيل الصوت"}
    >
      <View style={styles.audioPlay}>
        <Ionicons name={status.playing ? "pause" : "play"} size={18} color={colors.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.audioTitle}>منشور صوتي</Text>
        <Text style={styles.audioSub}>
          {status.isLoaded ? `المتبقي ${mm}:${ss}` : "بجهز الصوت…"}
        </Text>
      </View>
      <Ionicons name="mic" size={18} color={colors.goldText} />
    </Pressable>
  );
}

/** مرفق الملف (PDF أو مستند) — بيفتح بالعارض اللي على الجهاز. */
function FileAttachment({ url, label }: { url: string; label: string }) {
  return (
    <Pressable style={styles.fileBox} onPress={() => void Linking.openURL(url)}>
      <View style={styles.fileIcon}>
        <Ionicons name="document-text" size={20} color={colors.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.audioTitle} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.audioSub}>دوس عشان تفتح الملف</Text>
      </View>
      <Ionicons name="open-outline" size={18} color={colors.goldText} />
    </Pressable>
  );
}

/**
 * مرفق المنشور الحقيقي: صورة / فيديو / صوت / ملف — بيظهر في آخر الأخبار
 * وفي الملف الشخصي وفي تبويب الفيديو، وكل نوع ليه عارض مناسب.
 */
export function PostMedia({ path, type, autoPlay, onPress, cover, aspect, onCleanChange, postId, authorId }: PostMediaProps) {
  useMediaVersion();
  const [imageFailed, setImageFailed] = useState(false);
  const url = publicMediaUrl(path);
  if (!url) return null;
  const kind = (type ?? "").toLowerCase();

  if (kind === "video") {
    return <VideoAttachment url={url} cover={cover} onCleanChange={onCleanChange} postId={postId} authorId={authorId} />;
  }
  if (kind === "audio" || kind === "voice" || kind === "sound") {
    return <AudioAttachment url={url} />;
  }
  if (kind === "file" || kind === "pdf" || kind === "document") {
    const name = decodeURIComponent(url.split("/").pop() ?? "ملف");
    return <FileAttachment url={url} label={name} />;
  }
  // الافتراضي: صورة
  if (imageFailed) {
    return <FileAttachment url={url} label="مرفق" />;
  }
  return <PhotoAttachment url={url} onPress={onPress} aspect={aspect} onFail={() => setImageFailed(true)} />;
}

/**
 * عارض صورة المنشور بالحجم الكامل: يفتح بالضغط على الصورة، فيه تكبير/تصغير بإيماءة
 * وزر «التعليقات» بيروح لصفحة المنشور، وزر «مشاركة» بيشارك الرابط.
 */
export function ImageViewer({
  visible,
  url,
  onClose,
  onComments,
  onShare,
}: {
  visible: boolean;
  url: string | null;
  onClose: () => void;
  onComments?: () => void;
  onShare?: () => void;
}) {
  useMediaVersion();
  const [scale, setScale] = useState(1);
  if (!url) return null;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.viewerBackdrop}>
        <View style={styles.viewerBar}>
          <Pressable onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
          <View style={{ flexDirection: "row-reverse", gap: 18 }}>
            <Pressable onPress={() => setScale((v) => (v >= 2.4 ? 1 : v + 0.7))} hitSlop={10}>
              <Ionicons name="expand" size={22} color="#fff" />
            </Pressable>
            {!!onShare && (
              <Pressable onPress={onShare} hitSlop={10}>
                <Ionicons name="share-social-outline" size={22} color="#fff" />
              </Pressable>
            )}
          </View>
        </View>
        <ScrollView contentContainerStyle={styles.viewerScroll} maximumZoomScale={4} minimumZoomScale={1} centerContent>
          <Image source={{ uri: url }} style={[styles.viewerImage, { transform: [{ scale }] }]} resizeMode="contain" />
        </ScrollView>
        {!!onComments && (
          <Pressable style={styles.viewerComments} onPress={onComments}>
            <Ionicons name="chatbubble-ellipses" size={18} color={colors.ink} />
            <Text style={styles.viewerCommentsText}>التعليقات والتفاعل</Text>
          </Pressable>
        )}
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  image: { width: "100%", borderRadius: 20, marginTop: 0, backgroundColor: colors.surface2 },
  viewerBackdrop: { flex: 1, backgroundColor: "#000" },
  viewerBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 48, paddingBottom: 10 },
  viewerScroll: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  viewerImage: { width: 360, height: 520 },
  viewerComments: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, margin: 16, backgroundColor: colors.gold, borderRadius: 16, paddingVertical: 12 },
  viewerCommentsText: { color: colors.ink, fontSize: 13.5, fontWeight: "800" },
  videoBox: { width: "100%", borderRadius: 20, overflow: "hidden", marginTop: 0, backgroundColor: "#000" },
  video: { width: "100%", height: "100%" },
  audioBox: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    marginTop: 8,
    padding: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  audioPlay: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  audioTitle: { color: colors.text, fontSize: 13, fontFamily: "Cairo_700Bold", textAlign: "right" },
  audioSub: { color: colors.muted, fontSize: 11, textAlign: "right" },
  fileBox: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    marginTop: 8,
    padding: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  fileIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
}));
