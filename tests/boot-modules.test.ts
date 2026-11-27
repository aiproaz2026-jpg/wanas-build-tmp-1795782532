import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("index.js boot probe", () => {
  it("every probed module file exists", () => {
    const root = path.resolve(__dirname, "..");
    const src = fs.readFileSync(path.join(root, "index.js"), "utf8");
    const mods = [...src.matchAll(/require\("\.\/([^"]+)"\)/g)].map((m) => m[1]);
    const missing = mods.filter((m) => !["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx", "/index.js"].some((e) => fs.existsSync(path.join(root, m + e))));
    expect(missing).toEqual([]);
  });
});
