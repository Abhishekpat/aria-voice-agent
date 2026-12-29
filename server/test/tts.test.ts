import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type WebSocket from "ws";
import { SpokenReply } from "../voice/tts.ts";

/** A pretend Sarvam connection: records what is sent, and lets the test answer. */
class FakeSocket extends EventEmitter {
  texts: string[] = [];
  send(raw: string) {
    const message = JSON.parse(raw) as { type: string; data: { text: string } };
    if (message.type === "text") this.texts.push(message.data.text);
  }
  close() { this.emit("close", 1000); }
  audio(text: string) { this.emit("message", JSON.stringify({ type: "audio", data: { audio: Buffer.from(text).toString("base64") } })); }
  final() { this.emit("message", JSON.stringify({ type: "event", data: { event_type: "final" } })); }
  error() { this.emit("message", JSON.stringify({ type: "error", data: { message: "model call failed" } })); }
}

async function startReply() {
  const sockets = [new FakeSocket(), new FakeSocket()];
  const log: string[] = [];
  const as = (socket: FakeSocket) => Promise.resolve(socket as unknown as WebSocket);
  const reply = new SpokenReply(as(sockets[0]!), { voice: "v", speed: 1, languageCode: "en-IN" }, {
    onAudio: (pcm) => log.push(String(pcm)), onDone: () => log.push("done"), onError: () => log.push("failed"),
  }, () => as(sockets[1]!));
  await sleep(1);
  reply.say("One.");
  reply.say("Two.");
  reply.finish();
  return { first: sockets[0]!, second: sockets[1]!, log };
}

test("a voice failure is retried once, from the first sentence that was not spoken", async () => {
  const { first, second, log } = await startReply();
  first.audio("one");
  first.final();
  first.error();
  await sleep(1);
  assert.deepEqual(second.texts, ["Two."]);
  second.audio("two");
  second.final();
  assert.deepEqual(log, ["one", "two", "done"]);
});

test("a second voice failure is reported", async () => {
  const { first, second, log } = await startReply();
  first.error();
  await sleep(1);
  second.close();
  assert.deepEqual(log, ["failed"]);
});
