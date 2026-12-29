import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Database, type CallBody } from "../db.ts";

const body = (text: string): CallBody => ({
  endReason: "CUSTOMER", events: [], handoff: null, record: null, quality: null, overview: null, customInstructions: "",
  transcript: [{ n: 1, role: "customer", text, atMs: 1200 }],
});

// In its own file because it writes a real database to disk, which takes several seconds.
test("orders and calls survive a restart, and reset restores only the orders", { timeout: 45_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "aria-db-"));
  try {
    let db = await Database.open({ localDir: dir });
    assert.equal((await db.listOrders()).length, 6);
    assert.equal(await db.cancelIfProcessing("ORD-103"), true);
    const id = await db.startCall("key");
    assert.equal(id, "CALL-0001");
    await db.saveCall(id, 1, body("मेरा ऑर्डर ₹850"), null);
    await db.close();

    db = await Database.open({ localDir: dir });
    assert.equal((await db.get("ORD-103"))?.status, "Cancelled", "reopening must not undo a cancellation");
    assert.equal((await db.getCall(id))?.transcript[0]?.text, "मेरा ऑर्डर ₹850");
    await db.resetOrders();
    assert.equal((await db.get("ORD-103"))?.status, "Processing");
    assert.equal((await db.listCalls()).length, 1);
    assert.equal(await db.startCall("key"), "CALL-0002");
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
