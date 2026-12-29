import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Database, type CallBody } from "../db.ts";

const body = (text: string): CallBody => ({
  endReason: "CUSTOMER", events: [], handoff: null, record: null, quality: null, overview: null,
  transcript: [{ n: 1, role: "customer", text, atMs: 1200 }],
});

test("orders and calls survive a restart, and reset restores only the orders", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aria-db-"));
  try {
    let db = await Database.open({ localDir: dir });
    assert.equal((await db.listOrders()).length, 6);
    assert.equal(await db.cancelIfProcessing("ORD-103"), true);
    const id = await db.startCall();
    assert.equal(id, "CALL-0001");
    await db.saveCall(id, body("मेरा ऑर्डर ₹850"), true);
    await db.close();

    db = await Database.open({ localDir: dir });
    assert.equal((await db.get("ORD-103"))?.status, "Cancelled", "reopening must not undo a cancellation");
    assert.equal((await db.getCall(id))?.transcript[0]?.text, "मेरा ऑर्डर ₹850");
    await db.resetOrders();
    assert.equal((await db.get("ORD-103"))?.status, "Processing");
    assert.equal((await db.listCalls()).length, 1);
    assert.equal(await db.startCall(), "CALL-0002");
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only one of two simultaneous cancellations wins", async () => {
  const db = await Database.open();
  const results = await Promise.all([db.cancelIfProcessing("ORD-103"), db.cancelIfProcessing("ORD-103")]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(await db.cancelIfProcessing("ORD-105"), false);
  await db.close();
});

test("a live call is not listed until it ends, and saving twice keeps the first end time", async () => {
  const db = await Database.open();
  const id = await db.startCall();
  await db.saveCall(id, body("hello"), false);
  assert.equal((await db.listCalls()).length, 0);
  await db.saveCall(id, body("hello"), true);
  const endedAt = (await db.getCall(id))?.endedAt;
  await db.saveCall(id, body("hello again"), true);
  assert.equal((await db.getCall(id))?.endedAt, endedAt);
  assert.equal(await db.getCall("CALL-9999"), null);
  await db.close();
});
