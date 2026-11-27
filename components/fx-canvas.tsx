import React from "react";
import { StyleSheet, View } from "react-native";
import { blendM, effectFx, effectMatrix, ID, type FxKind } from "@/lib/story-effects";

/**
 * مُؤثّر Skia حقيقي (SkSL shader): ألوان بمصفوفة + جلتش + تموّج + شحذ + فاصل ألوان + حبيبات + فينييت + خطوط مسح.
 * بيرسم صورة القصة نفسها بالتأثير (مش طبقة فوقها). لو Skia مش متاحة (ويب/اختبارات) بيرجع null والمكوّن القديم (SVG) بيشتغل.
 * Skia: MIT. الشيدر مكتوب بالكامل في المشروع.
 */
type SkiaMod = typeof import("@shopify/react-native-skia");
type RnaMod = typeof import("react-native-reanimated");
let sk: SkiaMod | null = null;
let rna: RnaMod | null = null;
try {
  sk = require("@shopify/react-native-skia");
  rna = require("react-native-reanimated");
} catch {
  sk = null;
  rna = null;
}

const SRC = `
uniform shader image;
uniform float2 size;
uniform float t;
uniform float4 r0;
uniform float4 r1;
uniform float4 r2;
uniform float vig;
uniform float grain;
uniform float sharp;
uniform float glitch;
uniform float ripple;
uniform float scan;
uniform float split;
float hash(float2 p){ return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
half4 main(float2 xy) {
  float2 uv = xy / size;
  float2 p = xy;
  if (ripple > 0.0) {
    float2 d = uv - float2(0.5, 0.5);
    float r = length(d);
    float w = sin(r * 38.0 - t * 4.0) * 0.014 * ripple * (1.0 - smoothstep(0.0, 0.85, r));
    p += normalize(d + float2(0.0001, 0.0001)) * w * size.x;
  }
  float tick = floor(t * 8.0);
  float band = floor(uv.y * 26.0 + tick * 3.7);
  float gl = 0.0;
  if (glitch > 0.0) { gl = step(0.84, hash(float2(band, tick))); }
  float shift = gl * (hash(float2(band, 1.0)) - 0.5) * 0.14 * size.x * glitch;
  float sp = (split + gl * 0.014 * glitch) * size.x;
  half4 c = half4(0.0, 0.0, 0.0, 1.0);
  c.r = image.eval(p + float2(shift + sp, 0.0)).r;
  c.g = image.eval(p + float2(shift, 0.0)).g;
  c.b = image.eval(p + float2(shift - sp, 0.0)).b;
  if (sharp > 0.0) {
    half4 n = image.eval(p + float2(1.5, 0.0)) + image.eval(p - float2(1.5, 0.0)) + image.eval(p + float2(0.0, 1.5)) + image.eval(p - float2(0.0, 1.5));
    c.rgb = c.rgb + (c.rgb - n.rgb * 0.25) * half(sharp);
  }
  float3 col = float3(
    dot(r0.xyz, float3(c.rgb)) + r0.w,
    dot(r1.xyz, float3(c.rgb)) + r1.w,
    dot(r2.xyz, float3(c.rgb)) + r2.w);
  if (vig > 0.0) { col *= 1.0 - vig * smoothstep(0.32, 0.95, length(uv - float2(0.5, 0.5)) * 1.35); }
  if (grain > 0.0) { col += (hash(xy + float2(tick, tick * 1.7)) - 0.5) * grain; }
  if (scan > 0.0) { col *= 1.0 - scan * 0.14 * step(0.5, fract(xy.y * 0.5)); }
  return half4(half3(clamp(col, 0.0, 1.0)), 1.0);
}
`;

let effect: ReturnType<SkiaMod["Skia"]["RuntimeEffect"]["Make"]> | null | undefined;
function getEffect() {
  if (effect !== undefined) return effect;
  try { effect = sk ? sk.Skia.RuntimeEffect.Make(SRC) : null; } catch { effect = null; }
  return effect;
}

export const skiaAvailable = () => !!sk && !!rna && !!getEffect();

const has = (fx: FxKind[], k: FxKind) => fx.includes(k);
function params(key: string, strength: number, mat: number[]) {
  const fx = effectFx(key);
  const t = strength;
  const m = blendM(mat, t);
  return {
    r0: [m[0], m[1], m[2], m[4]], r1: [m[5], m[6], m[7], m[9]], r2: [m[10], m[11], m[12], m[14]],
    vig: has(fx, "vignette") ? 0.55 * t : 0,
    grain: has(fx, "grain") ? 0.1 * t : 0,
    sharp: has(fx, "sharp") ? 0.8 * t : 0,
    glitch: has(fx, "glitch") ? t : 0,
    ripple: has(fx, "ripple") ? t : 0,
    scan: has(fx, "scan") ? t : 0,
    split: key === "vhs" ? 0.004 * t : key === "glitch" || key === "cyber" ? 0.003 * t : 0,
  };
}

/** يرسم الصورة بالتأثير. لازم يتحط جوه View ليه حجم الميديا. */
export function FxImage({ uri, filter, strength = 1, animated = true }: { uri: string; filter: string; strength?: number; animated?: boolean }) {
  const mat = effectMatrix(filter) ?? ID;
  const eff = getEffect();
  if (!sk || !rna || !eff) return null;
  return <FxInner uri={uri} filter={filter} strength={strength} animated={animated} mat={mat} eff={eff} />;
}

function FxInner({ uri, filter, strength, animated, mat, eff }: { uri: string; filter: string; strength: number; animated: boolean; mat: number[]; eff: NonNullable<ReturnType<typeof getEffect>> }) {
  const { Canvas, Fill, Shader, ImageShader, useImage, useClock } = sk as SkiaMod;
  const { useDerivedValue } = rna as RnaMod;
  const [box, setBox] = React.useState({ w: 0, h: 0 });
  const image = useImage(uri);
  const clock = useClock();
  const p = params(filter, strength, mat);
  const uniforms = useDerivedValue(() => ({
    size: [box.w || 1, box.h || 1],
    t: animated ? clock.value / 1000 : 0,
    ...p,
  }), [box.w, box.h, filter, strength, animated]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {image && box.w > 0 && (
        <Canvas style={StyleSheet.absoluteFill}>
          <Fill>
            <Shader source={eff} uniforms={uniforms}>
              <ImageShader image={image} fit="cover" rect={{ x: 0, y: 0, width: box.w, height: box.h }} />
            </Shader>
          </Fill>
        </Canvas>
      )}
    </View>
  );
}
