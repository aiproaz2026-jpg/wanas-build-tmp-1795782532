import { useMediaVersion } from "@/lib/media";
import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { Image } from "@/components/fast-image";
import * as VideoThumbnails from "expo-video-thumbnails";
import { StoryTrunk } from "@/components/story-trunk";
import { publicMediaUrl } from "@/lib/media";
import { colors } from "@/constants/wanas";

const cache = new Map<string, string | null>();

/** فقاعة قصة بصورة مصغّرة حقيقية: الصورة نفسها، أو لقطة من الفيديو. */
export function StoryBubble({ mediaUrl, mediaType, ...rest }: { mediaUrl: string | null | undefined; mediaType: string | null | undefined } & Omit<React.ComponentProps<typeof StoryTrunk>, "uri" | "icon">) {
  useMediaVersion();
  const pub = publicMediaUrl(mediaUrl ?? null);
  const [thumb, setThumb] = useState<string | null>(pub && cache.has(pub) ? cache.get(pub) ?? null : null);
  useEffect(() => {
    if (mediaType !== "video" || !pub || cache.has(pub)) return;
    let alive = true;
    void VideoThumbnails.getThumbnailAsync(pub, { time: 500, quality: 0.5 })
      .then((r) => { cache.set(pub, r.uri); if (alive) setThumb(r.uri); })
      .catch(() => { cache.set(pub, null); });
    return () => { alive = false; };
  }, [pub, mediaType]);
  const uri = mediaType === "image" ? pub : thumb;
  const icon = mediaType === "audio" ? "mic" : mediaType === "image" || uri ? undefined : "play";
  return <StoryTrunk {...rest} uri={uri} icon={icon} />;
}

/** صورة صغيرة لصاحب القصة تحت كلمة «قصتك». */
export function OwnAvatar({ url }: { url: string | null | undefined }) {
  useMediaVersion();
  const u = publicMediaUrl(url ?? null);
  if (!u) return null;
  return <View style={{ width: 22, height: 22, borderRadius: 11, overflow: "hidden", borderWidth: 1, borderColor: colors.gold, marginTop: 2 }}><Image source={{ uri: u }} style={{ width: "100%", height: "100%" }} /></View>;
}
