import React from "react";
import { Image as RNImage, type ImageProps, type ImageResizeMode } from "react-native";
import { Image as ExpoImage, type ImageContentFit } from "expo-image";

/**
 * بديل `Image` بتاع react-native للعرض بس: كاش على الذاكرة والقرص + ظهور ناعم
 * بدل الوميض الفاضي وقت التحميل (زي إنستا). نفس الـprops (source/style/resizeMode/onLoad/onError)،
 * وبيرجع لـRN Image لو المصدر مش رابط.
 */
const FIT: Record<string, ImageContentFit> = { cover: "cover", contain: "contain", stretch: "fill", center: "none", repeat: "cover" };

function FastImageBase({ resizeMode, source, onLoad, onError, ...rest }: ImageProps, ref: React.Ref<unknown>) {
  const src = source as { uri?: string } | number | undefined;
  const remote = !!src && typeof src === "object" && !Array.isArray(src) && typeof src.uri === "string" && /^https?:/.test(src.uri);
  if (!remote) return <RNImage ref={ref as React.Ref<RNImage>} source={source} resizeMode={resizeMode as ImageResizeMode} onLoad={onLoad} onError={onError} {...rest} />;
  return (
    <ExpoImage
      {...(rest as object)}
      source={{ uri: (src as { uri: string }).uri }}
      contentFit={FIT[resizeMode ?? "cover"] ?? "cover"}
      cachePolicy="memory-disk"
      transition={140}
      recyclingKey={(src as { uri: string }).uri}
      onLoad={onLoad ? (e) => onLoad({ nativeEvent: { source: { width: e.source.width, height: e.source.height, uri: e.source.url } } } as never) : undefined}
      onError={onError ? () => onError({ nativeEvent: { error: "load" } } as never) : undefined}
    />
  );
}

export const Image = Object.assign(React.forwardRef(FastImageBase), {
  getSize: RNImage.getSize,
  prefetch: RNImage.prefetch,
  resolveAssetSource: RNImage.resolveAssetSource,
});
