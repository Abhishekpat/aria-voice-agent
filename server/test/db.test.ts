import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Database, type CallBody } from "../db.ts";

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

test("a live call is not listed until it ends, and saving twice keeps the first end time", async () => {
  const id = await db.startCall();
  await db.saveCall(id, body("hello"), false);
  assert.equal((await db.listCalls()).length, 0);
  await db.saveCall(id, body("hello"), true);
  const endedAt = (await db.getCall(id))?.endedAt;
  await db.saveCall(id, body("hello again"), true);
  assert.equal((await db.getCall(id))?.endedAt, endedAt);
  assert.equal(await db.getCall("CALL-9999"), null);
  await db.saveStrip(id, Buffer.from([1, 2, 255]));
  await db.updateCall(id, { overview: "abc" });
  assert.deepEqual([...(await db.getStrip(id))!], [1, 2, 255]);
  const updated = await db.getCall(id);
  assert.equal(updated?.overview, "abc");
  assert.equal(updated?.transcript.length, 1, "adding the score must not drop the transcript");
});
