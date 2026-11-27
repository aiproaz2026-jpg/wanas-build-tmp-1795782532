import WebSocket from "ws";
import { spawn } from "child_process";
import fs from "fs";
const ch = spawn("google-chrome", ["--headless=new","--no-sandbox","--disable-gpu","--remote-debugging-port=9333","--user-data-dir=/tmp/chr-cut","about:blank"],{stdio:"ignore"});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
let t; for(let i=0;i<50;i++){try{t=await (await fetch("http://127.0.0.1:9333/json")).json(); if(t.find(x=>x.type==="page"))break;}catch{} await sleep(200);}
const ws=new WebSocket(t.find(x=>x.type==="page").webSocketDebuggerUrl); await new Promise(r=>ws.on("open",r));
let id=0;const p=new Map();ws.on("message",m=>{const j=JSON.parse(m);if(j.id&&p.has(j.id)){p.get(j.id)(j);p.delete(j.id)}});
const send=(method,params={})=>new Promise(r=>{const i=++id;p.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
const ev=async(e)=>(await send("Runtime.evaluate",{expression:e,returnByValue:true,awaitPromise:true})).result?.result?.value;
await send("Page.enable");
await send("Page.addScriptToEvaluateOnNewDocument",{source:"window.__msgs=[];window.ReactNativeWebView={postMessage:function(s){window.__msgs.push(JSON.parse(s))}};"});
await send("Page.navigate",{url:"http://localhost:8765/index.html"}); await sleep(1500);
const b64="data:image/jpeg;base64,"+fs.readFileSync("/tmp/cut/portrait.jpg").toString("base64");
const t0=Date.now();
await ev(`window.__cut("t1", ${JSON.stringify(b64)}); 1`);
let out=null;
for(let i=0;i<110;i++){await sleep(1000); const m=await ev("JSON.stringify(window.__msgs.filter(x=>x.t!=='progress'))"); const arr=JSON.parse(m); const d=arr.find(x=>x.t==="done"||x.t==="error"); if(d){out=d;break;}}
console.log("elapsed",(Date.now()-t0)/1000, out?.t, out?.message||"");
if(out?.t==="done"){fs.writeFileSync("/tmp/cut/out.png",Buffer.from(out.data.split(",")[1],"base64"));}
ch.kill(); process.exit(0);
