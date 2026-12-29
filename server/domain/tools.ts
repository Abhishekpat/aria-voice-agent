import { eligibilityFor, POLICY } from "./policies.ts";
import { isClearYes, normalizeLast4, normalizeOrderId } from "./spoken.ts";
import type { Handoff, HandoffReason, Order, ToolEvent, ToolName, ToolResult } from "./types.ts";

/** Storage the tools need. The database and the tests each provide one. */
export interface OrderStore {
  get(id: string): Promise<Order | null>;
  /** Must be atomic: succeeds only if the order is still Processing at write time. */
  cancelIfProcessing(id: string): Promise<boolean>;
}

/** Everything the rules need to remember about one call. The model cannot write to this. */
export interface CallState {
  /** Counts customer turns. Used to prove the customer spoke after being asked to confirm. */
  customerTurn: number;
  /** Number of the latest transcript line. */
  line: number;
  lastCustomerText: string;
  verifiedOrderIds: Set<string>;
  verifiedCustomer: string | null;
  activeOrderId: string | null;
  failedVerifications: number;
  pendingCancel: { orderId: string; askedAtTurn: number } | null;
  handoff: Handoff | null;
  events: ToolEvent[];
}

export const MAX_FAILED_VERIFICATIONS = 3;

export function newCallState(): CallState {
  return {
    customerTurn: 0, line: 0, lastCustomerText: "", verifiedOrderIds: new Set(), verifiedCustomer: null,
    activeOrderId: null, failedVerifications: 0, pendingCancel: null, handoff: null, events: [],
  };
}

type Args = Record<string, unknown>;

/** Said right after a lookup, when the model is deciding what to do. It follows this far better than the long prompt. */
const NEXT_STEP: Partial<Record<Order["status"], string>> = {
  Processing: "If the customer asked to cancel, call cancel_order NOW, before saying anything.",
  Delivered: "If the customer said it arrived broken, damaged or defective, call transfer_to_human NOW with reason DAMAGED_PRODUCT. You cannot receive photos.",
};

async function getOrderDetails(args: Args, state: CallState, store: OrderStore): Promise<ToolResult> {
  const orderId = normalizeOrderId(args.order_id);
  if (!orderId) {
    return {
      ok: false, code: "INVALID_ORDER_ID",
      say: "That is not a valid order ID. Ask the customer to repeat it: it is ORD followed by three digits. Do not guess.",
    };
  }

  if (!state.verifiedOrderIds.has(orderId)) {
    if (state.failedVerifications >= MAX_FAILED_VERIFICATIONS) {
      return {
        ok: false, code: "VERIFICATION_LOCKED",
        say: "Too many failed attempts on this call. Do not try again. Offer to connect the customer to a person.",
      };
    }
    const last4 = normalizeLast4(args.phone_last4);
    if (!last4) {
      return {
        ok: false, code: "NEED_PHONE_LAST4",
        say: "Ask for the last 4 digits of the phone number on the order. Share nothing about the order yet.",
      };
    }
    const candidate = await store.get(orderId);
    if (!candidate || candidate.phoneLast4 !== last4) {
      state.failedVerifications++;
      // One answer for "no such order" and "wrong digits", so a caller cannot probe which orders exist.
      return {
        ok: false, code: "NO_MATCH",
        say: "The order ID and phone digits do not match our records. Say so, without saying which one is wrong, and ask for both again.",
      };
    }
    state.verifiedOrderIds.add(orderId);
    state.verifiedCustomer = candidate.customer;
  }

  const order = await store.get(orderId);
  if (!order) return { ok: false, code: "NO_MATCH", say: "The order could not be found. Ask for the order ID again." };

  state.activeOrderId = orderId;
  return {
    ok: true, code: "VERIFIED",
    say: `Verified. ${NEXT_STEP[order.status] ?? ""} Otherwise answer only what was asked. Use the eligibility values as they are.`,
    data: {
      order_id: order.id, customer: order.customer, item: order.item,
      value: `₹${order.valueInr}`, status: order.status,
      payment: order.payment === "Prepaid" ? "Prepaid: already paid, nothing to pay at the door" : "COD: pay at the door by cash or UPI",
      courier: order.courier, tracking: order.tracking, note: order.note,
      eligibility: eligibilityFor(order),
      ...(order.status === "Delivered" && { return_rule: `within ${POLICY.returnWindowDays} days of delivery, unopened and unused only` }),
    },
  };
}

async function cancelOrder(args: Args, state: CallState, store: OrderStore): Promise<ToolResult> {
  const orderId = normalizeOrderId(args.order_id);
  if (!orderId) {
    return { ok: false, code: "INVALID_ORDER_ID", say: "Ask the customer which order ID they want to cancel. Do not guess." };
  }
  // Rule 1: only a caller verified for THIS order can cancel it.
  if (!state.verifiedOrderIds.has(orderId)) {
    return {
      ok: false, code: "NOT_VERIFIED",
      say: "This order is not verified on this call. Ask for the last 4 digits of its phone number and use get_order_details first.",
    };
  }
  const order = await store.get(orderId);
  if (!order) return { ok: false, code: "NO_MATCH", say: "The order could not be found. Ask for the order ID again." };
  state.activeOrderId = orderId;

  // Rule 2: only a Processing order can be cancelled.
  if (order.status === "Cancelled") {
    state.pendingCancel = null;
    return { ok: false, code: "ALREADY_CANCELLED", say: "This order is already cancelled. Tell the customer that." };
  }
  if (order.status !== "Processing") {
    state.pendingCancel = null;
    const say = order.status === "Delivered"
      ? "Refused: the order is already delivered, so it cannot be cancelled. If they want to send it back, explain the returns policy."
      : `Refused: the order is ${order.status}, so it cannot be cancelled. Tell the customer they may refuse it at the door.`;
    return { ok: false, code: "NOT_CANCELLABLE", say, data: { status: order.status } };
  }

  // Rule 3: ask first, then need a clear yes in the customer's VERY NEXT turn.
  // If the talk moved on in between, a later "okay" must not cancel anything, so she asks again.
  const pending = state.pendingCancel;
  const isAnswer = pending?.orderId === orderId && state.customerTurn === pending.askedAtTurn + 1;
  if (!isAnswer || !isClearYes(state.lastCustomerText)) {
    state.pendingCancel = { orderId, askedAtTurn: state.customerTurn };
    return {
      ok: false, code: "CONFIRMATION_REQUIRED",
      say: `Not cancelled yet. Ask one short question that names the order, like "Shall I cancel ${orderId}, the ${order.item}?" When they say yes, call cancel_order again.`,
      data: { order_id: orderId, item: order.item },
    };
  }

  const cancelled = await store.cancelIfProcessing(orderId);
  state.pendingCancel = null;
  if (!cancelled) {
    return {
      ok: false, code: "NOT_CANCELLABLE",
      say: "Refused: the order left Processing a moment ago, so it can no longer be cancelled. They may refuse it at the door.",
    };
  }
  return {
    ok: true, code: "CANCELLED",
    say: "Cancelled. Tell the customer it is done. If they ask about refund timing, the policies do not cover it: offer a person.",
    data: { order_id: orderId, status: "Cancelled" },
  };
}

const HANDOFF_REASONS: readonly HandoffReason[] = [
  "DAMAGED_PRODUCT", "CUSTOMER_REQUEST", "NOT_COVERED_BY_POLICY", "VERIFICATION_FAILED",
];

async function transferToHuman(args: Args, state: CallState, store: OrderStore): Promise<ToolResult> {
  if (state.handoff) {
    return { ok: true, code: "ALREADY_TRANSFERRED", say: "The handoff is already in place. Close the call politely." };
  }
  // Customer and order come from what was verified, never from what the model claims.
  const order = state.activeOrderId ? await store.get(state.activeOrderId) : null;
  const reason = HANDOFF_REASONS.find((r) => r === args.reason) ?? "CUSTOMER_REQUEST";
  const summary = typeof args.summary === "string" && args.summary.trim()
    ? args.summary.trim().slice(0, 400)
    : "Customer asked to speak to a person.";
  state.handoff = {
    customer: order ? order.customer : null, orderId: order?.id ?? null, item: order?.item ?? null,
    reason, summary, at: Date.now(),
  };

  let say = "Handoff created. Tell the customer you are connecting them to a person who already has the details, then say goodbye.";
  if (reason === "DAMAGED_PRODUCT" && order) {
    say += eligibilityFor(order).damage_window === "OPEN"
      ? " Ask them to keep photos of the damage ready. The person will arrange the replacement."
      : " It is past the 48-hour damage window, so be honest that you cannot promise a replacement.";
  }
  return { ok: true, code: "TRANSFERRED", say, data: { ...state.handoff } };
}

const HANDLERS: Record<ToolName, (a: Args, s: CallState, o: OrderStore) => Promise<ToolResult>> = {
  get_order_details: getOrderDetails,
  cancel_order: cancelOrder,
  transfer_to_human: transferToHuman,
};

/** The single door between the model and the business. It never throws. */
export async function runTool(name: string, args: Args, state: CallState, store: OrderStore): Promise<ToolResult> {
  const handler = Object.hasOwn(HANDLERS, name) ? HANDLERS[name as ToolName] : undefined;
  if (!handler) return { ok: false, code: "UNKNOWN_TOOL", say: "That action does not exist. Continue without it." };

  let result: ToolResult;
  try {
    result = await handler(args, state, store);
  } catch (error) {
    console.error(`[tool] ${name} failed`, error);
    result = {
      ok: false, code: "SYSTEM_ERROR",
      say: "Our order system did not respond. Apologise, do not guess the answer, and offer to connect them to a person.",
    };
  }
  state.events.push({
    tool: name as ToolName, args, ok: result.ok, code: result.code,
    at: Date.now(), afterLine: state.line, ...(result.data && { result: result.data }),
  });
  return result;
}
