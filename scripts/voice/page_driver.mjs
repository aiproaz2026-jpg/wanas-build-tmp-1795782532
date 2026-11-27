// Drive one headless Chrome tab (fake mic) over CDP. usage: node page_driver.mjs <port> <url> <name>  — then JSON commands on stdin lines
import WebSocket from "ws";
import { spawn } from "child_process";
import readline from "readline";
const [port, url, name] = process.argv.slice(2);
const ch = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/chr-${name}`,
  "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.find(t=>t.type==="page")) break; } catch {} await sleep(200); }
const ws = new WebSocket(targets.find(t=>t.type==="page").webSocketDebuggerUrl);
await new Promise((r) => ws.on("open", r));
let id = 0; const pend = new Map();
ws.on("message", (m) => { const j = JSON.parse(m); if (j.id && pend.has(j.id)) { pend.get(j.id)(j); pend.delete(j.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
await send("Page.enable");
await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__msgs=[];window.ReactNativeWebView={postMessage:function(s){window.__msgs.push(JSON.parse(s))}};" });
await send("Browser.grantPermissions", { permissions: ["audioCapture"], origin: new URL(url).origin }).catch(() => {});
await send("Page.navigate", { url });
const rl = readline.createInterface({ input: process.stdin });
console.log("READY");
for await (const line of rl) {
  const cmd = line.trim(); if (!cmd) continue;
  if (cmd === "QUIT") { ch.kill(); process.exit(0); }
  const v = await ev(cmd);
  console.log("OUT " + JSON.stringify(v));
}
