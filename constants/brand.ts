/**
 * هوية WANAS الموحّدة (قرار المالك — نوفمبر 2026):
 * فاتح: خلفية #FFFFFF · كتابة سوداء · ذهبي #F2C85B للأزرار فقط وذهبي النص #7A5700.
 * داكن: خلفية #000000 · كتابة بيضاء · أيقونات ذهبية أو بيضاء · سطح #121218 · حدود #2B2B35.
 * الخط Cairo · انحناء البطاقة 24 · الأزرار والشرائح pill · لمس 44px.
 */

export type Scheme = "dark" | "light";

export type BrandPalette = {
  background: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  gold: string;
  goldText: string;
  goldSoft: string;
  red: string;
};

export const brandPalette: Record<Scheme, BrandPalette> = {
  dark: {
    background: "#000000",
    surface: "#121218",
    border: "#2B2B35",
    text: "#FFFFFF",
    muted: "#9B9BA8",
    gold: "#F2C85B",
    goldText: "#F2C85B",
    goldSoft: "#2B2616",
    red: "#ED5565",
  },
  light: {
    background: "#FFFFFF",
    surface: "#F4F4F7",
    border: "#DCDCE4",
    text: "#000000",
    muted: "#4A4A55",
    gold: "#F2C85B",
    goldText: "#7A5700",
    goldSoft: "#FBF1CC",
    red: "#ED5565",
  },
};

/** سطح ثانٍ (شرائح/حقول) وألوان الشارات — من دليل الهوية v1.0 نوفمبر 2026. */
export const surface2 = { dark: "#1C1C24", light: "#EAEAF0" } as const;
export const onPrimary = "#000000";
export const badgeColors = {
  official: "#E5484D",
  creator: "#E8A25A",
  public: "#5BC98A",
  org: "#4F7DF0",
  premium: "#E8C96A",
  partner: "#8B5CF6",
} as const;

/** ألوان التصنيف — نفسها في الوضعين (أفاتار · أختام · فئات). */
export const categoryColors = {
  turquoise: "#4FC3C7",
  pink: "#F07BA8",
  blue: "#5B8DEF",
  green: "#6FD593",
  orange: "#F0A152",
  purple: "#9B6DE8",
} as const;

export const categoryOrder = ["turquoise", "pink", "blue", "green", "orange", "purple"] as const;

/** مقاسات الخط من الدليل — Cairo. */
export const typography = {
  screenTitle: { fontFamily: "Cairo_900Black", fontSize: 26 },
  sectionTitle: { fontFamily: "Cairo_700Bold", fontSize: 22 },
  body: { fontFamily: "Cairo_400Regular", fontSize: 16 },
  small: { fontFamily: "Cairo_400Regular", fontSize: 12 },
  comment: { fontFamily: "Cairo_400Regular", fontSize: 10 },
  label: { fontFamily: "Cairo_600SemiBold", fontSize: 13 },
  button: { fontFamily: "Cairo_700Bold", fontSize: 15 },
} as const;

/** أسماء عائلات Cairo المحمّلة عبر @expo-google-fonts/cairo. */
export const cairoFonts = {
  regular: "Cairo_400Regular",
  medium: "Cairo_500Medium",
  semibold: "Cairo_600SemiBold",
  bold: "Cairo_700Bold",
  extraBold: "Cairo_800ExtraBold",
  black: "Cairo_900Black",
} as const;

/** المسافات والانحناء وحجم اللمس من دليل الهوية (v1.0). */
export const spacing = { screen: 16, card: 12, scale: [4, 8, 12, 16, 24, 32] } as const;
export const radius = { card: 24, pill: 999 } as const;
export const touch = { min: 44 } as const;
/** الانتقالات: 200–250ms ease-out، وتبديل الثيم/اللغة cross-fade 150ms. */
export const motion = { fast: 200, base: 250, crossFade: 150 } as const;
