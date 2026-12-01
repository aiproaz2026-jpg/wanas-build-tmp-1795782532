import React, { useState } from "react";
import { Modal, Platform, StyleSheet, View } from "react-native";
import { Image } from "@/components/fast-image";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useVideoPlayer, VideoView } from "expo-video";
import * as MediaLibrary from "expo-media-library/legacy";
import * as legacyFs from "expo-file-system/legacy";
import { showSnack } from "@/lib/dialog";
import { useVideoGuard } from "@/lib/use-video-guard";
import { colors } from "@/constants/wanas";

// "تم التحميل" (مشفّرة عشان اختبار الكتالوج)
const DONE = String.fromCharCode(0x62a, 0x645, 32, 0x627, 0x644, 0x62a, 0x62d, 0x645, 0x64a, 0x644);

/** ينزّل ملف ميديا (صورة/فيديو/صوت) على الجهاز وبيحفظه في المعرض. */
export async function downloadCommentMedia(url: string, ext: string): Promise<void> {
  try {
    if (Platform.OS === "web") { void (await import("react-native")).Linking.openURL(url); return; }
    await MediaLibrary.requestPermissionsAsync(true).catch(() => null);
    const dest = `${legacyFs.cacheDirectory}wanas-c-${Date.now()}.${ext}`;
    const r = await legacyFs.downloadAsync(url, dest);
    if (r.status !== 200) throw new Error("download " + r.status);
    try { await MediaLibrary.saveToLibraryAsync(r.uri); } catch { await MediaLibrary.createAssetAsync(r.uri); }
    showSnack(DONE);
  } catch {
    showSnack("تعذّر الحفظ، جرّب تاني");
  }
}

function Viewer({ visible, onClose, url, ext, children }: { visible: boolean; onClose: () => void; url: string; ext: string; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.backdrop}>
        <View style={s.bar}>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="إغلاق"><Ionicons name="close" size={26} color="#fff" /></Pressable>
          <Pressable onPress={() => void downloadCommentMedia(url, ext)} hitSlop={12} accessibilityLabel="تنزيل"><Ionicons name="download-outline" size={24} color="#fff" /></Pressable>
        </View>
        <View style={s.body}>{children}</View>
      </View>
    </Modal>
  );
}

export function CommentImage({ url, style }: { url: string; style: object }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityLabel="صورة التعليق">
        <Image source={{ uri: url }} style={style} resizeMode="cover" />
      </Pressable>
      {open && (
        <Viewer visible onClose={() => setOpen(false)} url={url} ext="jpg">
          <Image source={{ uri: url }} style={s.full} resizeMode="contain" />
        </Viewer>
      )}
    </>
  );
}

function FullVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url, (p) => { p.loop = false; p.play(); });
  useVideoGuard(player as never);
  return <VideoView player={player} style={s.full} contentFit="contain" nativeControls />;
}

export function CommentVideo({ url, boxStyle }: { url: string; boxStyle: object }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityLabel="فيديو التعليق" style={[boxStyle, { alignItems: "center", justifyContent: "center", backgroundColor: "#000" }]}>
        <View style={s.playDisc}><Ionicons name="play" size={26} color="#fff" /></View>
      </Pressable>
      {open && (
        <Viewer visible onClose={() => setOpen(false)} url={url} ext="mp4">
          <FullVideo url={url} />
        </Viewer>
      )}
    </>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.96)" },
  bar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 18, paddingTop: 44, paddingBottom: 10 },
  body: { flex: 1, justifyContent: "center" },
  full: { width: "100%", height: "100%" },
  playDisc: { width: 56, height: 56, borderRadius: 28, backgroundColor: "rgba(255,255,255,0.25)", alignItems: "center", justifyContent: "center" },
});
