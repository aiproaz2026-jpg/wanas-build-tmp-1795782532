import { describe, it, expect, vi } from "vitest";
vi.mock("expo-image-manipulator", () => ({}));
vi.mock("expo-file-system/legacy", () => ({}));
import { cutRgba } from "@/lib/native-cutout";
describe("cutRgba", () => {
  it("بيشيل الخلفية السادة وبيسيب الموضوع", () => {
    const w = 40, h = 40; const d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const inside = x >= 12 && x < 28 && y >= 12 && y < 28; d.set(inside ? [200, 20, 30, 255] : [250, 250, 250, 255], i); }
    const frac = cutRgba(d, w, h);
    expect(d[3]).toBe(0);
    expect(d[(20 * w + 20) * 4 + 3]).toBe(255);
    expect(frac).toBeGreaterThan(0.5);
  });
});
