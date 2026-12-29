import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SETTINGS } from "../config.ts";
import { SEED_ORDERS } from "../domain/seed-orders.ts";
import type { TranscriptLine } from "../domain/types.ts";
import { writeRecord } from "../review/record.ts";
import { findQuote, scoreCall } from "../review/score.ts";
import { testCall } from "./helpers.ts";

const lines = (...texts: string[]): TranscriptLine[] => texts.map((t, i) => ({
  n: i + 1, role: t.startsWith("C:") ? "customer" : "aria", text: t.slice(2).trim(), atMs: i * 1000,
}));
/** `answers` are the judge's replies in order. The second one is its second look at a finding. */
const scored = (transcript: TranscriptLine[], ...answers: unknown[]) => scoreCall(
  { transcript, events: [], customInstructions: "", orders: [...SEED_ORDERS] },
  async () => { const next = answers.shift(); if (next instanceof Error) throw next; return next as Record<string, unknown>; });
const quietly = async <T>(run: () => Promise<T>): Promise<T> => {
  const original = console.error;
  console.error = () => {};
  try { return await run(); } finally { console.error = original; }
};

test("an AI finding counts only when its quote is really in Aria's line", async () => {
  const talk = lines("C: what is the return policy", "A: You can return it within 30 days.");
  const fail = (line: number, quote: string) => ({ checks: [{ id: "policy", result: "FAIL", line, quote, reason: "It is 7 days", expected: "7 days", cause: "AGENT_ERROR" }] });

  const real = await scored(talk, fail(2, "within  30 DAYS"), { working: "30 is more than 7", stands: true });
  assert.equal(real.findings[0]?.quote, "within 30 days", "the quote is returned as spoken");
  assert.equal(real.critical, true);
  assert.ok(real.score! <= 40);

  for (const invented of [fail(2, "within 60 days"), fail(1, "return policy"), fail(9, "x"), fail(2, "")]) {
    const report = await scored(talk, invented);
    assert.equal(report.findings.length, 0);
    assert.equal(report.checks.find((c) => c.id === "policy")?.status, "NOT_REVIEWED");
  }
});

test("an AI finding that fails its second look costs nothing", async () => {
  const talk = lines("C: order 103", "A: It is ₹850, so shipping is free.");
  const wrong = { checks: [{ id: "policy", result: "FAIL", line: 2, quote: "shipping is free", reason: "₹850 is below ₹499", expected: "₹50", cause: "AGENT_ERROR" }] };
  const policy = async (second: unknown) => {
    const report = await scored(talk, wrong, second);
    assert.equal(report.findings.some((f) => f.checkId === "policy"), false);
    assert.equal(report.critical, false);
    return report.checks.find((c) => c.id === "policy")?.status;
  };
  assert.equal(await policy({ working: "850 is more than 499", stands: false }), "PASS");
  assert.equal(await quietly(() => policy(new Error("down"))), "NOT_REVIEWED");
  assert.equal(await policy({}), "NOT_REVIEWED");
});

test("if the AI is down, code checks still score the call and nothing is passed by default", async () => {
  const report = await quietly(() => scored(lines("C: shipping cost?", "A: It is ₹70."), new Error("down")));
  assert.equal(report.findings[0]?.quote, "₹70");
  assert.ok(report.checks.filter((c) => c.judgedBy === "AI").every((c) => c.status === "NOT_REVIEWED"));
  assert.equal(report.score, 0);
});

test("a call where nothing happened has no score instead of a perfect one", async () => {
  assert.equal((await scored(lines("A: Hi, this is Aria."), {})).score, null);
});

test("marks shared between findings add up to the check's weight", async () => {
  const report = await scored(lines("C: cost?", "A: It is ₹70 or ₹80.", "A: Maybe ₹90 or ₹95."), { checks: [] });
  assert.equal(report.findings.reduce((sum, f) => sum + f.marksLost, 0), report.checks.find((c) => c.id === "amounts_match")!.marksLost);
});

test("quotes with special characters are matched as text", () => {
  assert.equal(findQuote("It costs ₹850 (COD). OK?", "₹850 (COD)."), "₹850 (COD)");
  assert.equal(findQuote("आपका order cancel हो गया", "order  cancel हो"), "order cancel हो");
  assert.equal(findQuote("abc", ".*"), null);
});

test("facts in the record come from code, even if the model says otherwise", async () => {
  const call = testCall();
  call.says("cancel 103, 1177");
  await call.tool("get_order_details", { order_id: "103", phone_last4: "1177" });
  await call.tool("cancel_order", { order_id: "103" });
  call.says("haan");
  await call.tool("cancel_order", { order_id: "103" });
  const finished = { state: call.state, transcript: lines("C: cancel 103", "A: Done"), settings: { ...DEFAULT_SETTINGS, speed: 1.1 }, language: "Hinglish" as const };
  const record = await writeRecord("CALL-0007", finished, async () => ({
    customer_intent: "CANCEL_ORDER", customer_sentiment: "POSITIVE", call_summary: "Cancelled.", order_id: "ORD-999", customer_verified: false,
  }));
  assert.deepEqual(record, {
    call_id: "CALL-0007", customer_intent: "CANCEL_ORDER", order_id: "ORD-103", customer_verified: true, resolution_status: "RESOLVED",
    tools_used: ["get_order_details", "cancel_order"], handed_off_to_human: false, language: "Hinglish", customer_sentiment: "POSITIVE",
    voice_settings: { speed: 1.1, tone: "Friendly", reply_length: "Short" }, call_summary: "Cancelled.",
  });
  const withoutModel = await quietly(() => writeRecord("CALL-0008", finished, async () => { throw new Error("down"); }));
  assert.equal(withoutModel.customer_intent, "CANCEL_ORDER");
  assert.equal(withoutModel.resolution_status, "RESOLVED");
});
