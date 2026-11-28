import { describe, expect, it } from "vitest";

import { layoutDialog, normalizeDialogRequest } from "@/lib/dialog-layout";

describe("designed dialog request", () => {
  it("adds the default single button when a call passes none", () => {
    const req = normalizeDialogRequest("عنوان");
    expect(req.title).toBe("عنوان");
    expect(req.buttons).toHaveLength(1);
    expect(req.buttons[0].text).toBe("تمام");
    expect(req.cancelable).toBe(false);
    expect(req.message).toBeUndefined();
  });

  it("keeps a message only when it is text, and never shows 'undefined'", () => {
    expect(normalizeDialogRequest("t", "نص").message).toBe("نص");
    expect(normalizeDialogRequest("t", { nested: true }).message).toBeUndefined();
    expect(normalizeDialogRequest(undefined, null).title).toBe("");
    expect(normalizeDialogRequest(null, null).title).toBe("");
  });

  it("treats a dialog with a cancel button as dismissible unless told otherwise", () => {
    expect(normalizeDialogRequest("t", "m", [{ text: "إلغاء", style: "cancel" }]).cancelable).toBe(true);
    expect(normalizeDialogRequest("t", "m", [{ text: "تمام" }]).cancelable).toBe(false);
    expect(normalizeDialogRequest("t", "m", [{ text: "إلغاء", style: "cancel" }], { cancelable: false }).cancelable).toBe(false);
    expect(normalizeDialogRequest("t", "m", [], { cancelable: true }).cancelable).toBe(true);
  });

  it("keeps button order for a dialog without cancel", () => {
    const buttons = [{ text: "أ" }, { text: "ب" }, { text: "ج" }];
    expect(layoutDialog(buttons).ordered.map((b) => b.text)).toEqual(["أ", "ب", "ج"]);
  });
});

describe("designed dialog layout", () => {
  it("puts cancel last and keeps two buttons side by side", () => {
    const layout = layoutDialog([{ text: "إلغاء", style: "cancel" }, { text: "احذف", style: "destructive" }]);
    expect(layout.ordered.map((b) => b.text)).toEqual(["احذف", "إلغاء"]);
    expect(layout.horizontal).toBe(true);
    expect(layout.cancelBtn?.text).toBe("إلغاء");
    expect(layout.primaryIndex).toBe(-1);
  });

  it("stacks more than two buttons in one column", () => {
    const layout = layoutDialog([{ text: "إلغاء", style: "cancel" }, { text: "حفظ" }, { text: "مشاركة" }]);
    expect(layout.horizontal).toBe(false);
    expect(layout.ordered.map((b) => b.text)).toEqual(["حفظ", "مشاركة", "إلغاء"]);
  });

  it("highlights the first action, or the last button when there is no cancel", () => {
    expect(layoutDialog([{ text: "إلغاء", style: "cancel" }, { text: "حفظ" }, { text: "مشاركة" }]).primaryIndex).toBe(0);
    expect(layoutDialog([{ text: "أ" }, { text: "ب" }, { text: "ج" }]).primaryIndex).toBe(2);
    expect(layoutDialog([{ text: "أ" }, { text: "ب" }]).primaryIndex).toBe(0);
    expect(layoutDialog([{ text: "موافق" }]).primaryIndex).toBe(0);
  });

  it("never paints a destructive or cancel button as the primary action", () => {
    expect(layoutDialog([{ text: "احذف", style: "destructive" }, { text: "إلغاء", style: "cancel" }]).primaryIndex).toBe(-1);
    expect(layoutDialog([{ text: "إلغاء", style: "cancel" }]).primaryIndex).toBe(-1);
    expect(layoutDialog([{ text: "احذف", style: "destructive" }, { text: "حفظ" }, { text: "إلغاء", style: "cancel" }]).primaryIndex).toBe(-1);
  });

  it("survives buttons with no style and no text", () => {
    const layout = layoutDialog([{}, { text: "إلغاء", style: "cancel" }]);
    expect(layout.horizontal).toBe(true);
    expect(layout.primaryIndex).toBe(0);
    expect(layout.ordered[0].text).toBeUndefined();
  });
});
