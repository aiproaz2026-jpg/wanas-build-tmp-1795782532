import { describe, expect, it } from "vitest";
import { guardTranscript, isLooping, tooSmallToHoldSpeech, isHallucinationLine } from "../supabase/functions/ai-gateway/guard";

describe("no-speech guard (whisper hallucinations)", () => {
  it("keeps real speech", () => {
    const g = guardTranscript("اهلا يا جماعة النهارده هنروح السينما بالليل");
    expect(g.none).toBe(false);
    expect(g.text).toContain("السينما");
  });
  it("keeps a real short thanks when whisper is confident (has metrics)", () => {
    expect(guardTranscript("شكرا", [{ s: 0, e: 1, t: "شكرا", nsp: 0.02, lp: -0.2 }]).none).toBe(false);
  });
  it("drops a lone weak phrase from a model with no confidence metrics (silence hallucination)", () => {
    expect(guardTranscript("Thank you.").none).toBe(true);
  });
  it("drops known hallucinated outros", () => {
    for (const t of ["اشتركوا في القناة", "ترجمة نانسي قنقر", "Thanks for watching!", "Subtitles by the Amara.org community", "شكرا لمشاهدتكم", "موسيقى"]) {
      expect(guardTranscript(t).none, t).toBe(true);
    }
  });
  it("drops empty / whitespace", () => {
    expect(guardTranscript("   ").none).toBe(true);
    expect(guardTranscript("").reason).toBe("empty");
  });
  it("drops repetition loops", () => {
    expect(isLooping("لا لا لا لا لا لا لا")).toBe(true);
    expect(guardTranscript("ما تقولش ما تقولش ما تقولش ما تقولش ما تقولش").none).toBe(true);
    expect(isLooping("كلام عادي جدا ومفيش تكرار فيه خالص يا صاحبي")).toBe(false);
  });
  it("uses segment metadata: no_speech_prob / compression ratio / weak lines", () => {
    const g = guardTranscript("", [
      { s: 0, e: 2, t: "اهلا بيك", nsp: 0.05, lp: -0.3 },
      { s: 2, e: 4, t: "كلام وهمي", nsp: 0.9, lp: -1.6 },
      { s: 4, e: 6, t: "نص مكرر", cr: 3.1 },
      { s: 6, e: 7, t: "شكرا", nsp: 0.5, lp: -1.0 },
    ]);
    expect(g.none).toBe(false);
    expect(g.segments.map((s) => s.t)).toEqual(["اهلا بيك"]);
    expect(guardTranscript("", [{ s: 0, e: 3, t: "شكرا لمشاهدتكم", nsp: 0.1, lp: -0.2 }]).none).toBe(true);
    expect(guardTranscript("", [{ s: 0, e: 3, t: "hello", nsp: 0.95, lp: -2 }]).reason).toBe("segments_filtered");
  });
  it("too dense for the duration", () => {
    expect(guardTranscript(Array.from({ length: 60 }, (_, i) => "كلمة" + i).join(" "), [], { durationSec: 2 }).none).toBe(true);
  });
  it("tiny files skip the network call", () => {
    expect(tooSmallToHoldSpeech(500, "audio/mp4")).toBe(true);
    expect(tooSmallToHoldSpeech(5000, "audio/wav")).toBe(true);
    expect(tooSmallToHoldSpeech(40000, "audio/mp4")).toBe(false);
  });
  it("hallucination detector ignores diacritics/punctuation", () => {
    expect(isHallucinationLine("اِشْتَرِكُوا في القناة!!")).toBe(true);
  });
});
