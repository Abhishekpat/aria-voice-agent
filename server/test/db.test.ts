import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Database, type CallBody } from "../db.ts";
import type { ResumeData } from "../voice/session.ts";

const body = (text: string): CallBody => ({
  endReason: "CUSTOMER", events: [], handoff: null, record: null, quality: null, overview: null, customInstructions: "",
  transcript: [{ n: 1, role: "customer", text, atMs: 1200 }],
});

const db = await Database.open();
after(() => db.close());

test("only one of two simultaneous cancellations wins", async () => {
  const results = await Promise.all([db.cancelIfProcessing("ORD-103"), db.cancelIfProcessing("ORD-103")]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(await db.cancelIfProcessing("ORD-105"), false);
});

const open = { startedAt: 1 } as ResumeData;

test("a live call is not listed until it ends, and an ended call cannot be changed", async () => {
  const id = await db.startCall("key");
  await db.saveCall(id, 1, body("hello"), open);
  assert.equal((await db.listCalls()).length, 0);
  assert.equal(await db.saveCall(id, 1, body("hello"), null), true);
  const ended = await db.getCall(id);
  assert.equal(await db.saveCall(id, 1, body("hello again"), null), false);
  assert.deepEqual(await db.getCall(id), ended);
  assert.equal(await db.takeOver(id, "key"), null, "it is over");
  assert.equal(await db.getCall("CALL-9999"), null);
  await db.saveStrip(id, Buffer.from([1, 2, 255]));
  await db.updateCall(id, { overview: "abc" });
  assert.deepEqual([...(await db.getStrip(id))!], [1, 2, 255]);
  const updated = await db.getCall(id);
  assert.equal(updated?.overview, "abc");
  assert.equal(updated?.transcript.length, 1, "adding the score must not drop the transcript");
});

test("a dropped call goes to one new connection, and the old one can no longer write", async () => {
  const id = await db.startCall("secret");
  assert.equal(await db.takeOver(id, "secret"), null, "nothing was saved yet");
  await db.saveCall(id, 1, body("before"), open);
  assert.equal(await db.takeOver(id, "a guess"), null);
  const taken = await db.takeOver(id, "secret");
  assert.equal(taken?.connection, 2);
  assert.equal(taken?.body.transcript[0]?.text, "before");
  assert.deepEqual(taken?.resume, open);
  assert.equal(await db.saveCall(id, 1, body("late"), null), false, "the old connection must not end the call");
  assert.equal(await db.saveCall(id, 2, body("after"), open), true);
  assert.equal(JSON.stringify(await db.getCall(id)).includes("secret"), false, "the page can read calls, so the key stays out");
});
