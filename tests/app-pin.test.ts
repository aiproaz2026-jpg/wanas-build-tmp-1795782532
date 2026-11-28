import { describe, expect, it, vi } from "vitest";
vi.mock("expo-secure-store", () => ({}));
vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
import { hashPin, lockoutMs, sha256, validPin } from "../lib/app-pin";
const hex = (u: Uint8Array) => Array.from(u).map((x) => x.toString(16).padStart(2, "0")).join("");
describe("app pin", () => {
  it("sha256 known vector", () => { expect(hex(sha256(new TextEncoder().encode("abc")))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"); });
  it("salted hash differs per salt and pin", () => { expect(hashPin("1234", "a", 3)).not.toBe(hashPin("1234", "b", 3)); expect(hashPin("1234", "a", 3)).not.toBe(hashPin("1235", "a", 3)); });
  it("validates 4-8 digits", () => { expect(validPin("1234")).toBe(true); expect(validPin("12")).toBe(false); expect(validPin("12a4")).toBe(false); });
  it("lockout grows", () => { expect(lockoutMs(2)).toBe(0); expect(lockoutMs(3)).toBe(30000); expect(lockoutMs(8)).toBe(300000); });
});
