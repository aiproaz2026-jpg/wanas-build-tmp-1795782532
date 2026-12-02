// node scripts/ranking_core_test.mjs  (يحتاج typescript من node_modules)
import ts from "typescript"; import fs from "fs"; import assert from "assert";
const src = fs.readFileSync(new URL("../lib/ranking-core.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: "ESNext", target: "ES2020" } }).outputText;
const m = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
const now = Date.now(); const h = (n) => new Date(now - n * 3600000).toISOString();
const P = (id, a, o = {}) => ({ id, author_id: a, body: o.body ?? "نص عادي " + id, created_at: h(o.age ?? 1), likes_count: o.l ?? 0, comments_count: o.c ?? 0, views_count: o.v ?? 0 });
const ctx = { me: "me", follows: new Set(["f"]), now };
// 1 متابَع يتقدّم على غريب بنفس التفاعل
let r = m.rankLocal([P("s", "x", { l: 5, v: 50 }), P("f1", "f", { l: 5, v: 50 })], ctx);
assert.equal(r[0].id, "f1");
// 2 حداثة: جديد يغلب قديم بنفس التفاعل
r = m.rankLocal([P("old", "a", { age: 100, l: 20, v: 100 }), P("new", "b", { age: 1, l: 20, v: 100 })], ctx);
assert.equal(r[0].id, "new");
// 3 سبام: 8 بوستات بنفس النص في نفس الساعة ما يغطّوش على الباقي
const spam = Array.from({ length: 8 }, (_, i) => P("sp" + i, "spam", { body: "اشتري دلوقتي عرض خاص", l: 1 }));
r = m.rankLocal([...spam, P("n1", "n", { l: 3, c: 1, v: 30 }), P("n2", "n2", { l: 2, v: 20 })], ctx);
assert.deepEqual(r.slice(0, 2).map((x) => x.id).sort(), ["n1", "n2"]);
// 4 تنويع: كاتب واحد بيطلع مرة كل شوية
const many = Array.from({ length: 6 }, (_, i) => P("m" + i, "same", { body: "بوست رقم " + i + " مختلف", l: 10, v: 50 }));
r = m.rankLocal([...many, P("o1", "o", { l: 2, v: 30 })], ctx);
assert.ok(r.findIndex((x) => x.id === "o1") <= 2, "diversity");
// 5 لايكات مضروبة (لايكات >> مشاهدات) بتتعاقب
r = m.rankLocal([P("fake", "z", { l: 500, v: 5 }), P("real", "y", { l: 40, v: 400 })], ctx);
assert.equal(r[0].id, "real");
// 6 orderByIds + limit + seed
assert.deepEqual(m.orderByIds([{ id: "a" }, { id: "b" }, { id: "c" }], ["c", "a", "zz"]).map((x) => x.id), ["c", "a"]);
assert.equal(m.rankLocal(Array.from({ length: 50 }, (_, i) => P("p" + i, "a" + i)), ctx, 30).length, 30);
assert.equal(m.rankSeed(0), 0); assert.equal(m.rankSeed(600000), 1);
console.log("ranking-core: all 6 groups pass");
