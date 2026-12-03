import { describe, expect, it } from "vitest";
import { emptyState, parseStored, resetKey, serialize, tapOnce } from "../lib/tasbeeh-state";

describe("tasbeeh counter state", () => {
  it("كل لمسة تزيد واحد، والإجمالي يزيد معاها", () => {
    let s = emptyState();
    for (let i = 0; i < 5; i++) s = tapOnce(s, "subhan");
    expect(s.counts.subhan).toBe(5);
    expect(s.total).toBe(5);
  });

  it("العدّاد بيكمّل فوق الهدف (33) ومش بيتقفل ولا بيتصفّر", () => {
    let s = emptyState();
    for (let i = 0; i < 40; i++) s = tapOnce(s, "subhan");
    expect(s.counts.subhan).toBe(40);
    expect(s.total).toBe(40);
  });

  it("تغيير الذكر لا يصفّر اللي قبله", () => {
    let s = emptyState();
    for (let i = 0; i < 5; i++) s = tapOnce(s, "subhan");
    s = tapOnce(s, "hamd");
    expect(s.counts.subhan).toBe(5);
    expect(s.counts.hamd).toBe(1);
    expect(s.total).toBe(6);
  });

  it("التصفير بالزر بس، وبيصفّر الذكر الحالي ويسيب الإجمالي والباقي", () => {
    let s = emptyState();
    for (let i = 0; i < 5; i++) s = tapOnce(s, "subhan");
    s = tapOnce(s, "hamd");
    s = resetKey(s, "subhan");
    expect(s.counts.subhan).toBe(0);
    expect(s.counts.hamd).toBe(1);
    expect(s.total).toBe(6);
  });

  it("العدّ يفضل بعد إعادة التشغيل (تخزين وقراءة)", () => {
    let s = emptyState();
    for (let i = 0; i < 5; i++) s = tapOnce(s, "subhan");
    const restored = parseStored(serialize(s));
    expect(restored.counts.subhan).toBe(5);
    expect(restored.total).toBe(5);
    expect(tapOnce(restored, "subhan").counts.subhan).toBe(6);
  });

  it("قراءة بيانات تالفة ما بترميش", () => {
    expect(parseStored(null)).toEqual({ counts: {}, total: 0 });
    expect(parseStored("}{")).toEqual({ counts: {}, total: 0 });
    expect(parseStored('{"counts":{"x":-3,"y":"z"},"total":-1}')).toEqual({ counts: {}, total: 0 });
  });
});
