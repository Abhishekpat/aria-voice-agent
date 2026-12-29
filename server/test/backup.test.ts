// What happens when a provider fails. Small local servers play the providers, so the real network code runs.
import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { streamChat, type ChatEvent, type Provider } from "../voice/llm.ts";
import { openStt, type EarProvider, type SttEvents } from "../voice/stt.ts";

const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

async function model(t: TestContext, name: string, answer: RequestListener): Promise<Provider> {
  const server = createServer(answer).listen(0);
  t.after(() => { server.closeAllConnections(); server.close(); });
  await new Promise((ready) => server.once("listening", ready));
  return { name, url: `http://localhost:${(server.address() as AddressInfo).port}`, key: "k", model: "m", extra: {} };
}

async function ask(chain: Provider[]) {
  const switches: string[] = [];
  const events: ChatEvent[] = [];
  let error: Error | null = null;
  try {
    const onBackup = (failed: string, using: string) => { switches.push(`${failed} to ${using}`); };
    for await (const event of streamChat({ messages: [], onBackup }, chain)) events.push(event);
  } catch (caught) {
    error = caught as Error;
  }
  return { switches, error, text: events.map((e) => (e.type === "text" ? e.text : "")).join("") };
}

test("the backup model answers when the first one refuses or never answers", async (t) => {
  const backup = await model(t, "Backup", (_, response) => response.end(`${chunk("Hello")}data: [DONE]\n\n`));
  const busy = await model(t, "Busy", (_, response) => response.writeHead(429).end("too many requests"));
  const silent = await model(t, "Silent", () => {});
  const [afterBusy, afterSilent] = await Promise.all([ask([busy, backup]), ask([silent, backup])]);
  assert.deepEqual(afterBusy, { switches: ["Busy to Backup"], error: null, text: "Hello" });
  assert.deepEqual(afterSilent, { switches: ["Silent to Backup"], error: null, text: "Hello" });
});

test("the backup model does not start over once words have been spoken", async (t) => {
  const breaks = await model(t, "Breaks", (_, response) => {
    response.write(chunk("Your order"));
    setTimeout(() => response.destroy(), 30);
  });
  const backup = await model(t, "Backup", (_, response) => response.end(chunk("Hello")));
  const result = await ask([breaks, backup]);
  assert.equal(result.text, "Your order");
  assert.ok(result.error);
  assert.deepEqual(result.switches, []);
});

test("hearing moves to the other provider, or back to the only one", async () => {
  const events: SttEvents = { onSpeechStart() {}, onSpeechEnd() {}, onPartial() {}, onFinal() {}, onLost() {} };
  const ear = (name: string, works = true): EarProvider => ({
    name, key: "k", open: async () => { if (!works) throw new Error("down"); return { send() {}, close() {} }; },
  });
  assert.equal((await openStt(events, undefined, [ear("A", false), ear("B")])).provider, "B");
  assert.equal((await openStt(events, "A", [ear("A"), ear("B")])).provider, "B");
  assert.equal((await openStt(events, "A", [ear("A")])).provider, "A", "a short drop must not end the call");
  await assert.rejects(openStt(events, "A", [ear("A", false)]), /down/);
});
