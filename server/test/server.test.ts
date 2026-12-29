import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";
import type { ServerMessage } from "../protocol.ts";
import type { SttEvents } from "../voice/stt.ts";

// Empty values win over .env, so this test never spends credits.
for (const key of ["SARVAM_API_KEY", "DEEPGRAM_API_KEY", "GEMINI_API_KEY", "DATABASE_URL"]) process.env[key] = "";
const { Database } = await import("../db.ts");
const { CallServer } = await import("../calls.ts");
const { handleHttp } = await import("../http.ts");

const db = await Database.open();
const calls = new CallServer(db);
const server = createServer((request, response) => void handleHttp(request, response, db, calls));
calls.attach(server);
let host = "";

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const status = async (path: string, method = "GET") => (await fetch(`http://${host}${path}`, { method })).status;

/** Opens the socket, sends one message and returns everything the server said. */
const talk = (origin: string | undefined, message: string) => new Promise<string>((resolve) => {
  const socket = new WebSocket(`ws://${host}/ws`, origin === undefined ? {} : { origin });
  const heard: string[] = [];
  socket.on("open", () => socket.send(message));
  socket.on("message", (data) => heard.push(String(data)));
  socket.on("error", () => resolve("refused"));
  socket.on("close", () => resolve(heard.join("\n")));
});

test("only our own page can open a call, and odd Origin headers do not crash the server", async () => {
  const start = JSON.stringify({ type: "start", settings: {} });
  for (const origin of ["null", "https://evil.example", "http://", "::::"]) assert.equal(await talk(origin, start), "refused", origin);
  assert.match(await talk(`http://${host}`, start), /NOT_CONFIGURED/);
  assert.equal(await status("/healthz"), 200);
});

test("a message the server cannot read is answered, not ignored", async () => {
  assert.match(await talk(`http://${host}`, "not json"), /BAD_MESSAGE/);
});

test("bad addresses get an error and nothing outside the web folder is served", async () => {
  assert.equal(await status("/%E0%A4%A"), 400);
  assert.equal(await status("/..%2f..%2f.env"), 404);
  assert.equal(await status("/%5c..%5c..%5cpackage.json"), 404);
  assert.equal(await status("/api/calls/CALL-9999"), 404);
  assert.equal(await status("/api/calls/CALL-9999/score", "POST"), 404);
  assert.equal(await status("/api/nothing"), 404);
  assert.equal(await status("/api/voices/simran_enhi_customer/preview"), 503);
});

/** A server of its own with a scripted ear, brain and mouth. Several of them share the database, like on the host. */
async function scriptedServer(replies: string[]) {
  let ear!: SttEvents;
  const own = new CallServer(db, {
    missingKeys: () => [], deadMs: 1500, returnMs: 700,
    openStt: async (events) => { ear = events; return { provider: "Script", send() {}, close() {} }; },
    async *chat() { yield { type: "text", text: replies.shift() ?? "Okay." }; },
    createVoice: () => ({ prepare() {}, close() {}, speak: (_style, events) => ({
      say: () => events.onAudio(Buffer.alloc(4800)), finish: () => setTimeout(events.onDone, 0), cancel() {},
    }) }),
  });
  const web = createServer();
  own.attach(web);
  await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
  return { hear: (text: string) => ear.onFinal(text), close: () => web.close(), url: `ws://127.0.0.1:${(web.address() as AddressInfo).port}/ws` };
}

/** A browser that plays every reply at once. */
function browser(url: string, hello: object) {
  const socket = new WebSocket(url);
  const heard: ServerMessage[] = [];
  socket.on("open", () => socket.send(JSON.stringify(hello)));
  socket.on("message", (data, isBinary) => {
    if (isBinary) return;
    const message = JSON.parse(String(data)) as ServerMessage;
    heard.push(message);
    if (message.type !== "reply_end") return;
    socket.send(JSON.stringify({ type: "playback_started", replyId: message.replyId }));
    socket.send(JSON.stringify({ type: "playback_ended", replyId: message.replyId, playedMs: 100 }));
  });
  const waitFor = async <T extends ServerMessage["type"]>(type: T): Promise<Extract<ServerMessage, { type: T }>> => {
    for (let i = 0; i < 300; i++) {
      const found = heard.find((m) => m.type === type);
      if (found) return found as Extract<ServerMessage, { type: T }>;
      await sleep(10);
    }
    throw new Error(`no ${type} message`);
  };
  return { socket, heard, waitFor };
}

const savedCall = async (id: string) => {
  for (let i = 0; i < 300; i++) {
    const call = await db.getCall(id);
    if (call?.quality) return call;
    await sleep(20);
  }
  throw new Error(`${id} was never finished`);
};

test("a call survives a dropped connection, even when the next one reaches another server", async () => {
  const one = await scriptedServer(["Shipping is free from ₹499."]);
  const two = await scriptedServer(["Within 7 days."]);
  const before = browser(one.url, { type: "start", settings: {} });
  const { callId, key } = await before.waitFor("ready");
  await before.waitFor("reply_end");
  one.hear("is shipping free");
  await sleep(100);
  before.socket.terminate(); // no goodbye, exactly like a cut line

  const hello = { type: "resume", callId, key, settings: {}, end: false };
  const thief = browser(two.url, { ...hello, key: "a guess" });
  assert.equal((await thief.waitFor("error")).code, "CALL_OVER");
  const after = browser(two.url, hello);
  assert.equal((await after.waitFor("resumed")).lines.length, 3);
  await sleep(1000); // longer than the first server waits before it gives up
  assert.equal((await db.getCall(callId))?.endedAt, null, "the first server must not end a call that moved on");
  after.socket.send(JSON.stringify({ type: "end" }));
  await after.waitFor("call_ended");
  const saved = await savedCall(callId);
  assert.equal(saved.endReason, "CUSTOMER");
  assert.match(saved.transcript.map((l) => l.text).join(" "), /free from ₹499.*the line dropped/);
  one.close();
  two.close();
});

test("a line that goes silent without closing is noticed, and End still works from a new connection", async () => {
  const own = await scriptedServer([]);
  const frozen = browser(own.url, { type: "start", settings: {} });
  const { callId, key } = await frozen.waitFor("ready");
  await frozen.waitFor("reply_end");
  assert.ok(await frozen.waitFor("alive"), "the browser can tell a quiet line from a dead one");
  frozen.socket.pause(); // reads nothing more, so it answers no pings
  const again = browser(own.url, { type: "resume", callId, key, settings: {}, end: true });
  await again.waitFor("call_ended");
  assert.equal((await savedCall(callId)).endReason, "CUSTOMER");

  const lost = browser(own.url, { type: "start", settings: {} });
  const { callId: lostId } = await lost.waitFor("ready");
  await lost.waitFor("reply_end");
  lost.socket.pause();
  assert.equal((await savedCall(lostId)).endReason, "DISCONNECTED", "nobody came back");
  frozen.socket.terminate();
  lost.socket.terminate();
  own.close();
});

test("a whole call over the real socket is saved with its record and score", async () => {
  const own = await scriptedServer(["Shipping is free from ₹499.", "Take care, bye!"]);
  const socket = new WebSocket(own.url);
  const questions = ["mera order kab aayega, shipping free hai kya", "theek hai bas itna hi, thank you bye"];
  const callId = await new Promise<string>((resolve) => {
    socket.on("open", () => socket.send(JSON.stringify({ type: "start", settings: { speed: 1.2 } })));
    socket.on("message", (data, isBinary) => {
      if (isBinary) return assert.equal((data as Buffer).length, 4804, "audio carries a 4-byte reply id");
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type === "call_ended") resolve(message.callId);
      if (message.type !== "reply_end") return;
      socket.send(JSON.stringify({ type: "playback_started", replyId: message.replyId }));
      socket.send(JSON.stringify({ type: "playback_ended", replyId: message.replyId, playedMs: 100 }));
      const next = questions.shift();
      if (next) setTimeout(() => own.hear(next), 30);
    });
  });
  let saved = await db.getCall(callId);
  for (let i = 0; i < 100 && !saved?.quality; i++) { await sleep(30); saved = await db.getCall(callId); }
  assert.equal(saved?.endReason, "ARIA");
  assert.equal(saved?.transcript.length, 5);
  assert.equal(saved?.record?.language, "Hinglish");
  assert.equal(saved?.record?.voice_settings.speed, 1.2);
  assert.equal(Object.keys(saved!.record!).join(), "call_id,customer_intent,order_id,customer_verified,resolution_status,tools_used,handed_off_to_human,language,customer_sentiment,voice_settings,call_summary");
  assert.equal(saved?.quality?.findings.length, 0);
  socket.close();
  own.close();
});

test("reset puts a cancelled order back", async () => {
  await db.cancelIfProcessing("ORD-103");
  const orders = await (await fetch(`http://${host}/api/orders/reset`, { method: "POST" })).json() as { id: string; status: string }[];
  assert.equal(orders.find((o) => o.id === "ORD-103")?.status, "Processing");
});
