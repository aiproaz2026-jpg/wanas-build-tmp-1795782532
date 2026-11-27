import { buildVoiceRoomHtml } from "../../lib/voice-room-html";
import { readFileSync, writeFileSync } from "fs";
const [inp, out] = process.argv.slice(2);
const o = JSON.parse(readFileSync(inp, "utf8"));
writeFileSync(out, buildVoiceRoomHtml({ ...o, title: "test", video: false, recorded: false, sounds: false }));
