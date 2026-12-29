import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";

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

test("reset puts a cancelled order back", async () => {
  await db.cancelIfProcessing("ORD-103");
  const orders = await (await fetch(`http://${host}/api/orders/reset`, { method: "POST" })).json() as { id: string; status: string }[];
  assert.equal(orders.find((o) => o.id === "ORD-103")?.status, "Processing");
});
