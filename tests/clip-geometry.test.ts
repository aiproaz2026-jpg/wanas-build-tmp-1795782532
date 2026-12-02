import { describe, it, expect } from "vitest";
import { reelBox, swipeDecision, releaseDuration } from "../components/clip-geometry";

describe("clip geometry", () => {
  it("caps reel height at 78% of the screen and 9:16", () => {
    const b = reelBox(400, 900, true);
    expect(b.height).toBeCloseTo(702);
    expect(b.height).toBeLessThanOrEqual(900 * 0.78 + 0.001);
    const c = reelBox(400, 2000, true);
    expect(c.height).toBeCloseTo(711.1, 0);
  });
  it("landscape is 16:9", () => {
    const b = reelBox(400, 900, false);
    expect(b.height).toBeCloseTo(225);
  });
  it("swipe decisions", () => {
    expect(swipeDecision(-200, 0, 700)).toBe("next");
    expect(swipeDecision(-20, -0.8, 700)).toBe("next");
    expect(swipeDecision(150, 0, 700)).toBe("prev");
    expect(swipeDecision(-60, 0, 700)).toBe("stay");
  });
  it("release duration bounded", () => {
    expect(releaseDuration(700, -600, -2)).toBe(140);
    expect(releaseDuration(700, -60, -0.6)).toBe(320);
  });
});
