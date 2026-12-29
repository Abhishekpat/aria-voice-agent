// `npm run eval:voice` calls a running server with real audio, the way the browser does.
// A second synthetic voice plays the customer, over soft background noise, at normal speed.
// It reports what was heard and the time from the customer's last sound to Aria's first.
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";
import { DEFAULT_SETTINGS, config } from "../config.ts";
import type { ClientMessage, ServerMessage } from "../protocol.ts";
import { MIC_SAMPLE_RATE } from "../protocol.ts";
import { speakOnce, TTS_SAMPLE_RATE } from "../voice/tts.ts";

const SCRIPTS: Record<string, string[]> = {
  english: ["Hi, where is my order? It's O R D one zero one, and my number ends in four three two one.", "Okay, can I pay by UPI at the door?", "That's all, thank you. Bye!"],
  hinglish: ["मुझे अपना order cancel करना है, order ID एक सौ तीन, last four digits double one double seven.", "हाँ, cancel कर दो.", "नहीं बस इतना ही, thank you, bye."],
  hindi: ["नमस्ते, मेरी टोनर की बोतल टूटी हुई आई है। ऑर्डर नंबर एक सौ छह है, और फ़ोन नंबर के आख़िरी चार अंक चौबीस अड़सठ हैं।"],
  switching: ["What is your return policy?", "अच्छा, और shipping कितने की है?", "Okay, and how long does delivery take?"],
};
/** Set TARGET to a public address to test the hosted app instead. */
const TARGET = process.env.TARGET || `http://localhost:${config.port}`;
const CUSTOMER_VOICE = process.env.CUSTOMER_VOICE || "ishita_enhi_customer";
const FRAME_MS = 40;
const FRAME_SAMPLES = (MIC_SAMPLE_RATE * FRAME_MS) / 1000;

/** 24 kHz to 16 kHz by averaging neighbours, then soft noise like a quiet room. */
function toMicrophone(pcm: Buffer): Int16Array {
  const ratio = TTS_SAMPLE_RATE / MIC_SAMPLE_RATE;
  const out = new Int16Array(Math.floor(pcm.length / 2 / ratio));
  for (let i = 0; i < out.length; i++) {
    const at = Math.floor(i * ratio);
    out[i] = (pcm.readInt16LE(at * 2) + pcm.readInt16LE(Math.min(at + 1, pcm.length / 2 - 1) * 2)) / 2;
  }
  return out;
}
const lastSound = (samples: Int16Array) => samples.findLastIndex((s) => Math.abs(s) > 600);

async function call(name: string, lines: string[]): Promise<number[]> {
  const audio = await Promise.all(lines.map(async (text) => {
    const samples = toMicrophone(await speakOnce(text, { voice: CUSTOMER_VOICE, speed: 1, languageCode: "hi-IN" }));
    return samples.slice(0, lastSound(samples) + 1);
  }));
  const socket = new WebSocket(`${TARGET.replace(/^http/, "ws")}/ws`);
  const send = (message: ClientMessage) => socket.send(JSON.stringify(message));
  const log: string[] = [];
  const waits: number[] = [];
  let speaking = null as Int16Array | null;
  let position = 0;
  let customerStoppedAt = 0;
  let waiting = false;
  let playUntil = 0;
  let ended = false;
  let next = 0;

  socket.on("message", (data, isBinary) => {
    if (isBinary) {
      const bytes = data as Buffer;
      const now = Date.now();
      if (playUntil < now) {
        playUntil = now;
        send({ type: "playback_started", replyId: bytes.readUInt32LE(0) });
        if (waiting) { waits.push(now - customerStoppedAt); waiting = false; }
      }
      playUntil += ((bytes.length - 4) / 2 / TTS_SAMPLE_RATE) * 1000;
      return;
    }
    const message = JSON.parse(String(data)) as ServerMessage;
    if (message.type === "notice" || message.type === "error") log.push(`  !! ${message.message}`);
    if (message.type === "tool") log.push(`  -- ${message.event.code} ${JSON.stringify(message.event.args)}`);
    if (message.type === "interrupt") playUntil = 0;
    if (message.type === "reply_end") {
      setTimeout(() => {
        send({ type: "playback_ended", replyId: message.replyId, playedMs: 0 });
        const line = audio[next++];
        if (line) setTimeout(() => { speaking = line; position = 0; }, 400);
        else setTimeout(() => { if (!ended) send({ type: "end" }); }, 1500);
      }, Math.max(0, playUntil - Date.now()));
    }
    if (message.type === "call_ended") { ended = true; log.push(`  ended: ${message.reason} ${message.callId}`); }
    if (message.type === "line") {
      const mark = `${message.line.n}`;
      const at = log.findIndex((l) => l.startsWith(`${mark}.`));
      const text = `${mark}. ${message.line.role === "aria" ? "ARIA    " : "HEARD   "} ${message.line.text}${message.line.latencyMs !== undefined ? `  [${message.line.latencyMs} ms]` : ""}`;
      if (at >= 0) log[at] = text; else log.push(text);
    }
  });
  await new Promise((resolve, reject) => { socket.once("open", resolve); socket.once("error", reject); });
  send({ type: "start", settings: DEFAULT_SETTINGS });

  const startedAt = Date.now();
  for (let frame = 0; !ended && Date.now() - startedAt < 75_000; frame++) {
    const chunk = Buffer.alloc(FRAME_SAMPLES * 2);
    for (let i = 0; i < FRAME_SAMPLES; i++) {
      const voice = speaking?.[position + i] ?? 0;
      chunk.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(voice + (Math.random() - 0.5) * 120))), i * 2);
    }
    if (speaking) {
      position += FRAME_SAMPLES;
      if (position >= speaking.length) { speaking = null; customerStoppedAt = Date.now(); waiting = true; }
    }
    if (socket.readyState === WebSocket.OPEN) socket.send(chunk);
    await sleep(Math.max(0, startedAt + (frame + 1) * FRAME_MS - Date.now()));
  }
  socket.close();
  console.log(`\n${name}\n${log.join("\n")}\n  response times: ${waits.join(", ")} ms`);
  return waits;
}

const wanted = process.argv[2];
const chosen = Object.entries(SCRIPTS).filter(([name]) => !wanted || name === wanted);
// Fresh orders before and after, so the cancellation is real and the demo data is left as it was.
const resetOrders = () => fetch(`${TARGET}/api/orders/reset`, { method: "POST" });
await resetOrders();
const all = (await Promise.all(chosen.map(([name, lines]) => call(name, lines)))).flat().sort((a, b) => a - b);
await resetOrders();
console.log(`\nMedian response ${all[Math.floor(all.length / 2)]} ms, slowest ${all.at(-1)} ms, over ${all.length} replies.`);
process.exit(0);
