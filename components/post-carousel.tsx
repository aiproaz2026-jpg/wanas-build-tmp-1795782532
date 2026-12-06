import { useMediaVersion } from "@/lib/media";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Dimensions, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Image } from "@/components/fast-image";
import { PostMedia } from "@/components/post-media";
import { colors } from "@/constants/wanas";
import { publicMediaUrl } from "@/lib/media";
import { type PostMediaItem, type PostMediaTag } from "@/lib/post-media-items";
import { AccountCard, TagChip } from "@/components/post-tags";
import { useRouter } from "expo-router";

/**
 * كاروسيل منشور: صور وفيديو في منشور واحد.
 * سحب جانبي بين العناصر، نقط تحت، عدّاد «٢/٥»، والفيديو بيشتغل مكانه جوه الكارت.
 * الضغط على صورة بيفتح العارض بالحجم الكامل على نفس العنصر.
 */
export function PostCarousel({
  items,
  onOpenAt,
  cover,
  postId,
  authorId,
}: {
  items: PostMediaItem[];
  onOpenAt?: (index: number) => void;
  /** غلاف الفيديو (posts.music.vc) لو موجود. */
  cover?: string | null;
  /** معرّف المنشور — بيتنقل للمشغّل عشان أزرار التفاعل/التنزيل تشتغل. */
  postId?: string | null;
  authorId?: string | null;
}) {
  useMediaVersion();
  const [width, setWidth] = useState(Dimensions.get("window").width - 32);
  const [index, setIndex] = useState(0);
  const [tagPerson, setTagPerson] = useState<PostMediaTag | null>(null);
  const router = useRouter();
  const listRef = useRef<FlatList<PostMediaItem>>(null);

  const onViewable = useRef(({ viewableItems }: { viewableItems: { index: number | null }[] }) => {
    const first = viewableItems.find((v) => typeof v.index === "number");
    if (first && typeof first.index === "number") setIndex(first.index);
  }).current;
  const viewConfig = useRef({ itemVisiblePercentThreshold: 60, minimumViewTime: 80 }).current;

  if (items.length < 2) return null;

  return (
    <View style={styles.wrap} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width) || width)}>
      <FlatList
        ref={listRef}
        data={items}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(it, i) => `${i}-${it.url}`}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={viewConfig}
        renderItem={({ item, index: i }) => (
          <View style={{ width }}>
            <PostMedia
              path={item.url}
              type={item.type}
              aspect={item.w && item.h ? item.w / item.h : null}
              cover={item.type === "video" ? cover : null}
              onPress={item.type === "image" ? () => onOpenAt?.(i) : undefined}
            />
            {!!item.tags?.length && (
              <View style={styles.tagsLayer} pointerEvents="box-none">
                <TagChip person={item.tags[0]} extra={item.tags.length - 1} onPress={() => setTagPerson(item.tags![0])} />
              </View>
            )}
          </View>
        )}
      />
      <AccountCard
        person={tagPerson}
        visible={!!tagPerson}
        onClose={() => setTagPerson(null)}
        onOpenProfile={(id) => { setTagPerson(null); router.push({ pathname: "/user/[id]", params: { id } }); }}
      />
      <View pointerEvents="none" style={styles.counter}>
        <Text style={styles.counterText}>{`${index + 1}/${items.length}`}</Text>
      </View>
      <View pointerEvents="none" style={styles.dots}>
        {items.map((it, i) => (
          <View key={`${it.url}-${i}`} style={[styles.dot, i === index && styles.dotOn]} />
        ))}
      </View>
    </View>
  );
}

/** صفحة واحدة في العارض: صورة بتتكبّر بإصبعين وبضغطة مزدوجة، أو فيديو بيشتغل مكانه. */
function ZoomPage({ url, width, height }: { url: string; width: number; height: number }) {
  const scale = useSharedValue(1);
  const saved = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);

  const reset = useCallback(() => {
    scale.value = withTiming(1);
    saved.value = 1;
    tx.value = withTiming(0);
    ty.value = withTiming(0);
  }, [scale, saved, tx, ty]);

  const toggle = useCallback(() => {
    if (scale.value > 1.05) {
      scale.value = withTiming(1);
      saved.value = 1;
      tx.value = withTiming(0);
      ty.value = withTiming(0);
    } else {
      scale.value = withTiming(2.5);
      saved.value = 2.5;
    }
  }, [scale, saved, tx, ty]);

  const pinch = Gesture.Pinch()
    .onBegin(() => {
      saved.value = scale.value;
    })
    .onUpdate((e) => {
      scale.value = Math.min(5, Math.max(1, saved.value * e.scale));
    })
    .onEnd(() => {
      if (scale.value <= 1.02) {
        scale.value = withTiming(1);
        tx.value = withTiming(0);
        ty.value = withTiming(0);
      }
    });

  const pan = Gesture.Pan()
    .onBegin(() => {
      sx.value = tx.value;
      sy.value = ty.value;
    })
    .onUpdate((e) => {
      if (scale.value <= 1.02) return;
      tx.value = sx.value + e.translationX;
      ty.value = sy.value + e.translationY;
    })
    .onEnd(() => {
      if (scale.value <= 1.02) {
        tx.value = withTiming(0);
        ty.value = withTiming(0);
      }
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      runOnJS(toggle)();
    });

  const composed = Gesture.Simultaneous(Gesture.Race(pinch, doubleTap), pan);

  const anim = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={composed}>
      <Animated.View style={{ width, height, alignItems: "center", justifyContent: "center" }}>
        <Animated.View style={anim}>
          <Image source={{ uri: url }} style={{ width, height: height * 0.82 }} resizeMode="contain" />
        </Animated.View>
        <Pressable onPress={reset} hitSlop={10} style={styles.zoomReset}>
          <Ionicons name="scan-outline" size={16} color="#fff" />
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * عارض ميديا المنشور بالحجم الكامل: سحب بين العناصر، عدّاد فوق،
 * شريط مصغّر تحت للتنقل السريع، تكبير بإصبعين وضغطة مزدوجة للصور،
 * والفيديو بيشتغل مكانه جوه العارض.
 */
export function PostCarouselViewer({
  visible,
  items,
  startIndex = 0,
  onClose,
  cover,
  postId,
  authorId,
}: {
  visible: boolean;
  items: PostMediaItem[];
  startIndex?: number;
  onClose: () => void;
  cover?: string | null;
  postId?: string | null;
  authorId?: string | null;
}) {
  useMediaVersion();
  const { width, height } = Dimensions.get("window");
  const [index, setIndex] = useState(startIndex);
  const [viewerTag, setViewerTag] = useState<PostMediaTag | null>(null);
  const router = useRouter();
  const listRef = useRef<FlatList<PostMediaItem>>(null);
  const thumbsRef = useRef<FlatList<PostMediaItem>>(null);

  useEffect(() => {
    if (!visible) return;
    setIndex(startIndex);
    const t = setTimeout(() => {
      listRef.current?.scrollToOffset({ offset: width * startIndex, animated: false });
      thumbsRef.current?.scrollToIndex({ index: startIndex, animated: false, viewPosition: 0.5 });
    }, 30);
    return () => clearTimeout(t);
  }, [visible, startIndex, width]);

  const onViewable = useRef(({ viewableItems }: { viewableItems: { index: number | null }[] }) => {
    const first = viewableItems.find((v) => typeof v.index === "number");
    if (first && typeof first.index === "number") {
      setIndex(first.index);
      thumbsRef.current?.scrollToIndex({ index: first.index, animated: true, viewPosition: 0.5 });
    }
  }).current;
  const viewConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;

  const goTo = (i: number) => {
    listRef.current?.scrollToOffset({ offset: width * i, animated: true });
    setIndex(i);
  };

  if (!items.length) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.viewer}>
        <View style={styles.viewerBar}>
          <Pressable onPress={onClose} hitSlop={12}>
            <Ionicons name="close" size={26} color="#fff" />
          </Pressable>
          <Text style={styles.viewerCounter}>{`${index + 1}/${items.length}`}</Text>
          <View style={{ width: 26 }} />
        </View>

        <FlatList
          ref={listRef}
          data={items}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(it, i) => `v-${i}-${it.url}`}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={viewConfig}
          renderItem={({ item }) => (
            <View style={{ width, height: height - 190 }}>
              {!!item.tags?.length && (
                <View style={styles.viewerTags} pointerEvents="box-none">
                  <TagChip person={item.tags[0]} extra={item.tags.length - 1} onPress={() => setViewerTag(item.tags![0])} />
                </View>
              )}
              {item.type === "video" ? (
                <View style={styles.viewerVideo}>
                  <PostMedia path={item.url} type="video" cover={cover} postId={postId} authorId={authorId} autoPlay />
                </View>
              ) : (
                <ZoomPage url={publicMediaUrl(item.url) ?? item.url} width={width} height={height - 190} />
              )}
            </View>
          )}
        />

        <AccountCard
          person={viewerTag}
          visible={!!viewerTag}
          onClose={() => setViewerTag(null)}
          onOpenProfile={(id) => { setViewerTag(null); router.push({ pathname: "/user/[id]", params: { id } }); }}
        />
        {items.length > 1 && (
          <View style={styles.strip}>
            <FlatList
              ref={thumbsRef}
              data={items}
              horizontal
              showsHorizontalScrollIndicator={false}
              keyExtractor={(it, i) => `t-${i}-${it.url}`}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 12, flexDirection: "row-reverse" }}
              onScrollToIndexFailed={() => undefined}
              renderItem={({ item, index: i }) => (
                <Pressable onPress={() => goTo(i)} style={[styles.thumb, i === index && styles.thumbOn]}>
                  {item.type === "image" ? (
                    <Image source={{ uri: publicMediaUrl(item.url) ?? item.url }} style={styles.thumbImg} resizeMode="cover" />
                  ) : (
                    <View style={[styles.thumbImg, styles.thumbVideo]}>
                      <Ionicons name="play" size={16} color="#fff" />
                    </View>
                  )}
                </Pressable>
              )}
            />
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", marginTop: 0 },
  counter: { position: "absolute", top: 12, left: 12, backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 12, paddingHorizontal: 9, paddingVertical: 3 },
  counterText: { color: "#fff", fontSize: 11.5, fontWeight: "800" },
  dots: { position: "absolute", bottom: 10, alignSelf: "center", flexDirection: "row-reverse", gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, backgroundColor: "rgba(0,0,0,0.35)" },
  dot: { width: 5.5, height: 5.5, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.5)" },
  dotOn: { backgroundColor: "#fff", width: 14 },
  viewer: { flex: 1, backgroundColor: "#000" },
  viewerBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingTop: 46, paddingBottom: 8 },
  viewerCounter: { color: "#fff", fontSize: 14, fontWeight: "800" },
  viewerVideo: { flex: 1, justifyContent: "center" },
  zoomReset: { position: "absolute", bottom: 14, right: 16, width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" },
  strip: { position: "absolute", bottom: 26, left: 0, right: 0 },
  tagsLayer: { position: "absolute", bottom: 14, left: 14 },
  viewerTags: { position: "absolute", bottom: 16, left: 16, zIndex: 3 },
  thumb: { width: 54, height: 54, borderRadius: 10, overflow: "hidden", borderWidth: 2, borderColor: "transparent", opacity: 0.65 },
  thumbOn: { borderColor: colors.gold, opacity: 1 },
  thumbImg: { width: "100%", height: "100%" },
  thumbVideo: { alignItems: "center", justifyContent: "center", backgroundColor: "#222" },
});
