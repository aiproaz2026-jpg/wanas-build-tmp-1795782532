import { describe, expect, it } from "vitest";

import { errorMessage } from "@/lib/errors";
import { authErrorMessage } from "@/lib/auth-errors";
import { escapeLike, friendlyDmError } from "@/lib/dm-errors";

const FALLBACK = "جرّب تاني";

describe("errorMessage", () => {
  it("uses a real Error message", () => {
    expect(errorMessage(new Error("boom"))).toBe("حصلت مشكلة غير متوقعة. جرّب تاني.");
    expect(errorMessage(new TypeError("bad type"))).toBeTruthy();
  });

  it("reads Supabase-style errors that are not Error instances", () => {
    expect(errorMessage({ message: "duplicate key", code: "23505" })).toBe("ده موجود قبل كده.");
    expect(errorMessage({ message: "m", details: "d", hint: "h", code: "42501" })).toBeTruthy();
    expect(errorMessage({ details: "row level security", hint: "check policy" })).toBeTruthy();
    expect(errorMessage({ error_description: "Invalid login credentials" })).toBeTruthy();
  });

  it("falls back for empty, missing and non-text errors", () => {
    expect(errorMessage(undefined)).toBe(FALLBACK);
    expect(errorMessage(null)).toBe(FALLBACK);
    expect(errorMessage("")).toBe(FALLBACK);
    expect(errorMessage(0)).toBe(FALLBACK);
    expect(errorMessage({})).toBe(FALLBACK);
    expect(errorMessage({ code: "PGRST116" })).toBe(FALLBACK);
    expect(errorMessage(new Error(""))).toBe(FALLBACK);
    expect(errorMessage(undefined, "مخصص")).toBe("مخصص");
  });

  it("keeps a plain string and a custom fallback", () => {
    expect(errorMessage("الشبكة وقعت")).toBe("الشبكة وقعت");
    expect(errorMessage({}, "حاول تاني")).toBe("حاول تاني");
  });

  it("prefers the first non-empty text field over later ones", () => {
    expect(errorMessage({ message: 42, error_description: "ed" })).toBe("حصلت مشكلة غير متوقعة. جرّب تاني.");
  });
});

describe("authErrorMessage", () => {
  it("explains mail-provider failures instead of leaking them", () => {
    expect(authErrorMessage(new Error("Error sending confirmation email"))).toContain("إعداد البريد");
    expect(authErrorMessage("error sending recovery email")).toContain("إعداد البريد");
    expect(authErrorMessage("Application-specific password required")).toContain("بيانات الدخول");
    expect(authErrorMessage("Email address not authorized")).toContain("Gmail");
    expect(authErrorMessage("email rate limit exceeded")).toContain("استنى");
  });

  it("recognises expired or used codes in either word order", () => {
    const expected = "الكود غير صحيح أو انتهت صلاحيته";
    expect(authErrorMessage("Token has expired or is invalid")).toContain(expected);
    expect(authErrorMessage("invalid otp")).toContain(expected);
    expect(authErrorMessage("This code has already been used")).toContain(expected);
  });

  it("never leaks an English error to the user", () => {
    expect(authErrorMessage(new Error("network down"))).toBe("حصلت مشكلة، جرّب تاني.");
    expect(authErrorMessage("For security purposes, you can only request this after 35 seconds.")).toContain("35");
    expect(authErrorMessage("User already registered")).toContain("متسجل");
    expect(authErrorMessage("Unable to validate email address: invalid format")).toContain("الإيميل");
    expect(authErrorMessage("")).toBe("حصلت مشكلة، جرّب تاني.");
    expect(authErrorMessage(undefined, "خطأ مخصص")).toBe("خطأ مخصص");
    expect(authErrorMessage({ message: "ignored object" })).toBe("حصلت مشكلة، جرّب تاني.");
  });
});

describe("friendlyDmError", () => {
  it("maps network failures to a retry-later message", () => {
    for (const m of ["Network request failed", "Failed to fetch", "request timeout", "client offline"]) {
      expect(friendlyDmError(m)).toContain("مفيش اتصال بالنت");
    }
  });

  it("maps server guards to their own messages", () => {
    expect(friendlyDmError("blocked_by_peer")).toContain("حظر");
    expect(friendlyDmError("recipient_not_accepting")).toContain("مش بيستقبل رسائل");
    expect(friendlyDmError("account_banned")).toContain("موقوف");
  });

  it("keeps the original reason for anything else", () => {
    expect(friendlyDmError("row level security")).toBe("الرسالة ما اتبعتتش: row level security");
    expect(friendlyDmError("weird", "مقدرتش أبعت")).toBe("مقدرتش أبعت: weird");
  });
});

describe("escapeLike", () => {
  it("escapes the LIKE wildcards and the escape character itself", () => {
    expect(escapeLike("50%_off")).toBe("50\\%\\_off");
    expect(escapeLike("back\\slash")).toBe("back\\\\slash");
    expect(escapeLike("عادي")).toBe("عادي");
    expect(escapeLike("")).toBe("");
  });
});
