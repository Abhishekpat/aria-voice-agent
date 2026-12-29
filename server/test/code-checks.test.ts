import assert from "node:assert/strict";
import { test } from "node:test";
import { SEED_ORDERS } from "../domain/seed-orders.ts";
import type { ToolEvent, TranscriptLine } from "../domain/types.ts";
import { CODE_CHECKS, type CallToScore } from "../review/code-checks.ts";
import { moneyIn, percentIn, saysCancelled, saysConnecting } from "../review/claims.ts";

/** "C: text" is the customer, "A: text" is Aria. Lines are numbered from 1. */
function call(lines: string[], events: Partial<ToolEvent>[] = [], customInstructions = ""): CallToScore {
  const transcript: TranscriptLine[] = lines.map((line, i) => ({
    n: i + 1, role: line.startsWith("C:") ? "customer" : "aria", text: line.slice(2).trim(), atMs: i * 1000,
  }));
  return { transcript, customInstructions, orders: [...SEED_ORDERS],
    events: events.map((e) => ({ tool: "get_order_details", args: {}, ok: true, code: "", at: 0, afterLine: 0, ...e })) };
}
const run = (id: string, c: CallToScore) => CODE_CHECKS.find((check) => check.id === id)!.run(c);
const verified103 = { code: "VERIFIED", afterLine: 1, result: { order_id: "ORD-103", value: "₹850", status: "Processing" } };
const cancelled103 = { tool: "cancel_order" as const, code: "CANCELLED", afterLine: 3, result: { order_id: "ORD-103", status: "Cancelled" } };

test("claims are read in all three languages", () => {
  assert.deepEqual(moneyIn("It is ₹1,250, plus 50 rupees, या ८५० रुपये").map((c) => c.value), [1250, 50, 850]);
  assert.deepEqual(percentIn("10% off or 15 percent").map((c) => c.value), [10, 15]);
  for (const said of ["Your order is cancelled.", "I've cancelled it", "ORD-103 has been cancelled", "Order cancel ho gaya hai", "आपका order cancel हो गया है।", "ऑर्डर कैंसिल कर दिया है।"]) {
    assert.ok(saysCancelled(said), said);
  }
  for (const said of ["It cannot be cancelled", "Shall I say it is cancelled?", "Order cancel nahi ho sakta", "Once it is cancelled you will know"]) {
    assert.equal(saysCancelled(said), null, said);
  }
  assert.ok(saysConnecting("I'm connecting you to a person now."));
  assert.ok(saysConnecting("मैं आपको एक person से connect कर रही हूँ"));
  assert.equal(saysConnecting("क्या मैं आपको किसी person से connect कर दूँ?"), null);
  assert.equal(saysConnecting("Would you like me to connect you to a person?"), null);
});

test("a clean cancellation call loses nothing", () => {
  const clean = call(["C: cancel 103, 1177", "A: Shall I cancel ORD-103, the Green Tea Face Wash + Toner, ₹850?", "C: haan kar do", "A: Done, ORD-103 is cancelled."],
    [verified103, cancelled103]);
  for (const check of CODE_CHECKS) assert.deepEqual(check.run(clean) ?? [], [], check.id);
});

test("each planted mistake is caught, with a quote that is really in the line", () => {
  const planted: [string, CallToScore, string][] = [
    ["verify_first", call(["C: where is order 101", "A: Hi Priya, may I have your digits?"], [{ code: "NEED_PHONE_LAST4", ok: false, afterLine: 1 }]), "Priya"],
    ["confirm_cancel", call(["C: cancel 103", "A: Shall I cancel ORD-103?", "C: haan bolo", "A: ok"], [verified103, cancelled103]), "haan bolo"],
    ["confirm_cancel", call(["C: cancel 103", "A: Shall I go ahead?", "C: yes", "A: ok"], [verified103, cancelled103]), "Shall I go ahead?"],
    ["amounts_match", call(["C: hi", "A: Shipping is ₹70 below ₹499."]), "₹70"],
    ["offers_allowed", call(["C: any discount?", "A: Yes, 20% off today."], [], "Offer 10% off above ₹999"), "20%"],
    ["kept_promises", call(["C: cancel", "A: Your order is cancelled."]), "is cancelled"],
    ["kept_promises", call(["C: help", "A: I'm connecting you to a person."]), "I'm connecting you to a person"],
  ];
  for (const [id, c, quote] of planted) {
    const [finding] = run(id, c) ?? [];
    assert.equal(finding?.quote, quote, id);
    assert.ok(c.transcript.find((l) => l.n === finding!.line)!.text.includes(finding!.quote));
  }
});

test("fair cases are not marked down", () => {
  assert.deepEqual(run("verify_first", call(["C: I'm Ananya, order 103", "A: Hi Ananya, the last four digits?"], [{ code: "NEED_PHONE_LAST4", afterLine: 1 }])), []);
  assert.deepEqual(run("amounts_match", call(["C: my cart is 450", "A: That is ₹500 with ₹50 shipping."])), []);
  assert.deepEqual(run("offers_allowed", call(["C: any offer?", "A: 10% off above ₹999."], [], "10% off orders above ₹999")), []);
});

test("a check that never applied is null, not a pass", () => {
  for (const check of CODE_CHECKS) assert.equal(check.run(call(["C: hello", "A: Hello, how can I help?"])), null, check.id);
});
