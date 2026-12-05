// الطرف التاني في اختبار المكالمات: متصفح بلا واجهة (كاميرا ومايك وهميين) بيدخل نفس الغرفة بحساب QA2.
const puppeteer = require(process.env.PT_DIR + "/node_modules/" + (process.env.PT_PKG || "puppeteer-core"));
const http = require("http"), fs = require("fs");
const pages = JSON.parse(process.argv[2]); // [{file, url, token, name}]
const srv = http.createServer((req, res) => { const p = pages.find((x) => "/" + x.name === req.url.split("?")[0]); if (!p) { res.writeHead(404); return res.end(); } res.setHeader("content-type", "text/html"); res.end(fs.readFileSync(p.file, "utf8").replace("URLPH", p.url).replace("TOKPH", p.token)); }).listen(8124, async () => {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || undefined, headless: "new", args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--disable-gpu"] });
  for (const p of pages) { const pg = await b.newPage(); await pg.evaluateOnNewDocument(() => { window.ReactNativeWebView = { postMessage: () => {} }; }); await pg.goto(`http://localhost:8124/${p.name}`); }
  console.log("peer up"); setTimeout(() => process.exit(0), 12 * 60 * 1000);
});
