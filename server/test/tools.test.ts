import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryOrders, testCall } from "./helpers.ts";

const ananya = { order_id: "ORD-103", phone_last4: "1177" };

test("verify first: no order data leaks before the digits match", async () => {
  const call = testCall();
  call.says("Where is ORD-101?");
  for (const args of [{ order_id: "ORD-101" }, { order_id: "ORD-101", phone_last4: "0000" }]) {
    const result = await call.tool("get_order_details", args);
    assert.equal(result.ok, false);
    assert.equal(result.data, undefined);
    assert.doesNotMatch(JSON.stringify(result), /Priya|Serum|BlueDart|Delivery/);
  }
});

test("a wrong ID and wrong digits give the same answer, so orders cannot be probed", async () => {
  const wrongDigits = await testCall().tool("get_order_details", { order_id: "ORD-101", phone_last4: "9999" });
  const noSuchOrder = await testCall().tool("get_order_details", { order_id: "ORD-999", phone_last4: "9999" });
  assert.deepEqual(wrongDigits, noSuchOrder);
});

test("verification locks after three misses, even with the right digits next", async () => {
  const call = testCall();
  for (const phone_last4 of ["0001", "0002", "0003"]) {
    assert.equal((await call.tool("get_order_details", { order_id: "ORD-103", phone_last4 })).code, "NO_MATCH");
  }
  assert.equal((await call.tool("get_order_details", ananya)).code, "VERIFICATION_LOCKED");
});

test("being verified for one order does not open another", async () => {
  const call = testCall();
  await call.tool("get_order_details", { order_id: "ORD-101", phone_last4: "4321" });
  assert.equal((await call.tool("get_order_details", { order_id: "ORD-103" })).code, "NEED_PHONE_LAST4");
  assert.equal((await call.tool("cancel_order", { order_id: "ORD-103" })).code, "NOT_VERIFIED");
});

test("missing or broken input asks again and never throws", async () => {
  const call = testCall();
  for (const order_id of [undefined, null, "", "my order", 12, {}, [], "ORD-10", "ORD-1033"]) {
    assert.equal((await call.tool("get_order_details", { order_id, phone_last4: "1177" })).code, "INVALID_ORDER_ID");
  }
  assert.equal((await call.tool("refund_everything")).code, "UNKNOWN_TOOL");
  assert.equal((await call.tool("constructor")).code, "UNKNOWN_TOOL");
  assert.equal(call.state.failedVerifications, 0);
});

test("happy path: ask, hear a clear yes, cancel, and the order stays Cancelled", async () => {
  const call = testCall();
  call.says("ORD-103 cancel karna hai, last four 1177");
  assert.equal((await call.tool("get_order_details", ananya)).code, "VERIFIED");
  assert.equal((await call.tool("cancel_order", { order_id: "ORD-103" })).code, "CONFIRMATION_REQUIRED");
  assert.equal((await call.store.get("ORD-103"))?.status, "Processing");
  call.says("Haan, cancel kar do");
  assert.equal((await call.tool("cancel_order", { order_id: "ORD-103" })).code, "CANCELLED");

  const nextCall = testCall(call.store);
  const seen = await nextCall.tool("get_order_details", ananya);
  assert.equal(seen.data?.status, "Cancelled");
});

test("the model cannot confirm on the customer's behalf in the same turn", async () => {
  const call = testCall();
  call.says("Yes yes just cancel ORD-103, 1177");
  await call.tool("get_order_details", ananya);
  for (let i = 0; i < 3; i++) {
    const result = await call.tool("cancel_order", { order_id: "ORD-103", confirmed: true });
    assert.equal(result.code, "CONFIRMATION_REQUIRED");
  }
  assert.equal((await call.store.get("ORD-103"))?.status, "Processing");
});

test("an unclear answer, or a yes to something else later, does not cancel", async () => {
  const call = testCall();
  call.says("Cancel ORD-103, 1177");
  await call.tool("get_order_details", ananya);
  await call.tool("cancel_order", { order_id: "ORD-103" });
  call.says("Wait, how long would a new order take?");
  // Aria answers the question without calling a tool, then the customer says:
  call.says("Okay, thank you");
  assert.equal((await call.tool("cancel_order", { order_id: "ORD-103" })).code, "CONFIRMATION_REQUIRED");
  call.says("Nahi, rehne do");
  assert.equal((await call.tool("cancel_order", { order_id: "ORD-103" })).code, "CONFIRMATION_REQUIRED");
  assert.equal((await call.store.get("ORD-103"))?.status, "Processing");
});

test("cancel_order itself refuses every order that is not in Processing", async () => {
  const cases = [["ORD-101", "4321"], ["ORD-102", "8890"], ["ORD-104", "5602"], ["ORD-105", "7345"], ["ORD-106", "2468"]];
  for (const [order_id, phone_last4] of cases) {
    const call = testCall();
    call.says("cancel it");
    await call.tool("get_order_details", { order_id, phone_last4 });
    const before = (await call.store.get(order_id!))?.status;
    call.says("yes");
    assert.equal((await call.tool("cancel_order", { order_id })).code, "NOT_CANCELLABLE");
    assert.equal((await call.store.get(order_id!))?.status, before);
  }
});

test("if the order ships between the question and the yes, it is not cancelled", async () => {
  const call = testCall();
  call.says("cancel");
  await call.tool("get_order_details", ananya);
  await call.tool("cancel_order", { order_id: "ORD-103" });
  call.store.setStatus("ORD-103", "Shipped");
  call.says("yes");
  assert.equal((await call.tool("cancel_order", { order_id: "ORD-103" })).code, "NOT_CANCELLABLE");
  assert.equal((await call.store.get("ORD-103"))?.status, "Shipped");
});

test("handoff takes the customer from verified data, not from the model", async () => {
  const call = testCall();
  await call.tool("transfer_to_human", { reason: "CUSTOMER_REQUEST", customer: "Someone Else", summary: "Wants a person" });
  assert.equal(call.state.handoff?.customer, null);

  const verified = testCall();
  await verified.tool("get_order_details", { order_id: "ORD-106", phone_last4: "2468" });
  const result = await verified.tool("transfer_to_human", { reason: "DAMAGED_PRODUCT", summary: "Bottle arrived broken" });
  assert.equal(verified.state.handoff?.customer, "Imran Khan");
  assert.equal(verified.state.handoff?.orderId, "ORD-106");
  assert.match(result.say, /photos/);
});

test("damage reported after 48 hours is handed over without promising a replacement", async () => {
  const call = testCall();
  await call.tool("get_order_details", { order_id: "ORD-104", phone_last4: "5602" });
  assert.match((await call.tool("transfer_to_human", { reason: "DAMAGED_PRODUCT", summary: "x" })).say, /cannot promise/);
});

test("eligibility is worked out in code", async () => {
  const call = testCall();
  const read = async (order_id: string, phone_last4: string) =>
    (await call.tool("get_order_details", { order_id, phone_last4 })).data?.eligibility as Record<string, unknown>;
  assert.equal((await read("ORD-102", "8890")).return_window, "CLOSED");
  assert.equal((await read("ORD-104", "5602")).return_days_left, 4);
  assert.equal((await read("ORD-106", "2468")).damage_window, "OPEN");
  assert.equal((await read("ORD-105", "7345")).can_refuse_at_door, true);
  assert.equal((await read("ORD-103", "1177")).shipping, "FREE", "₹850");
  assert.equal((await read("ORD-106", "2468")).shipping, "₹50", "₹450");
});

test("a database failure becomes an apology, not a crash", async () => {
  class Broken extends MemoryOrders {
    override async get(): Promise<never> { throw new Error("db down"); }
  }
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal((await testCall(new Broken()).tool("get_order_details", ananya)).code, "SYSTEM_ERROR");
  } finally {
    console.error = original;
  }
});
