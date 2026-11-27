/** رموز التصميم v3 — مسافات 8pt، أنصاف أقطار، ذهبي ونس، ظلال. ملف جديد مش متوصّل لسه بأي شاشة. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 16, lg: 22, xl: 30, pill: 999 } as const;
export const GOLD_STOPS: [string, string, string] = ["#FBE08A", "#F2C14E", "#D98A2B"];
export const ON_GOLD = "#2A1A00";
export const HEART_RED = "#FF4D67";
export const type = {
  title: { fontSize: 21, lineHeight: 30, fontFamily: "Cairo_700Bold" },
  h2: { fontSize: 17, lineHeight: 26, fontFamily: "Cairo_700Bold" },
  body: { fontSize: 14.5, lineHeight: 27, fontFamily: "Cairo_400Regular" },
  small: { fontSize: 12, lineHeight: 18, fontFamily: "Cairo_600SemiBold" },
  tiny: { fontSize: 10.5, lineHeight: 15, fontFamily: "Cairo_600SemiBold" },
} as const;
export const shadow = {
  card: { shadowColor: "#000", shadowOpacity: 0.28, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  float: { shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 26, shadowOffset: { width: 0, height: 14 }, elevation: 16 },
  glow: (c: string) => ({ shadowColor: c, shadowOpacity: 0.55, shadowRadius: 16, shadowOffset: { width: 0, height: 0 }, elevation: 6 }),
} as const;
