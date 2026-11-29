import React from "react";
import { StyleSheet, View } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";

/** مشغّل فيديو نضيف لفقاعات المحادثة: عناصر تحكم النظام بس، من غير شريط تعديل. */
export function ChatVideo({ url, width = 250 }: { url: string; width?: number }) {
  const p = useVideoPlayer(url, (pl) => { pl.loop = false; });
  return (
    <View style={[st.box, { width, height: Math.round(width * 9 / 16) + 40 }]}>
      <VideoView player={p} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls allowsPictureInPicture={false} />
    </View>
  );
}
const st = StyleSheet.create({ box: { borderRadius: 14, overflow: "hidden", backgroundColor: "#000" } });
