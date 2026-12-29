// Every code the server can send, in plain words for the screen.
import type { EndReason } from "../../../server/protocol.ts";
import type {
  CallRecord, HandoffReason, Intent, QualityCheck, QualityFinding, Resolution, Sentiment, ToolEvent,
} from "../../../server/domain/types.ts";

export const INTENTS: Record<Intent, string> = {
  ORDER_STATUS: "Order status",
  CANCEL_ORDER: "Cancel an order",
  RETURN_REQUEST: "Return request",
  DAMAGED_PRODUCT: "Damaged product",
  POLICY_QUESTION: "Policy question",
  HUMAN_REQUEST: "Asked for a person",
  OTHER: "Something else",
};

export const RESOLUTIONS: Record<Resolution, string> = {
  RESOLVED: "Resolved",
  HANDED_OFF: "Handed to a person",
  UNRESOLVED: "Not resolved",
};

export const SENTIMENTS: Record<Sentiment, string> = {
  POSITIVE: "Positive", NEUTRAL: "Neutral", NEGATIVE: "Negative",
};

export const HANDOFF_REASONS: Record<HandoffReason, string> = {
  DAMAGED_PRODUCT: "Product arrived damaged",
  CUSTOMER_REQUEST: "Customer asked for a person",
  NOT_COVERED_BY_POLICY: "Not covered by store policy",
  VERIFICATION_FAILED: "Could not verify the customer",
};

const END_REASONS: Record<EndReason, string> = {
  CUSTOMER: "Ended by the customer",
  ARIA: "Ended by Aria",
  SILENCE: "Ended after a long silence",
  HANDOFF: "Ended after the handoff",
  TIME_LIMIT: "Reached the time limit",
  DISCONNECTED: "Connection dropped",
  ERROR: "Stopped by an error",
};

export function endReason(reason: string | null): string {
  if (!reason) return "Still running";
  return END_REASONS[reason as EndReason] ?? reason;
}

export const outcome = (record: CallRecord) =>
  record.handed_off_to_human ? RESOLUTIONS.HANDED_OFF : RESOLUTIONS[record.resolution_status];

export const JUDGES: Record<QualityCheck["judgedBy"], string> = {
  CODE: "Checked by code",
  AI: "Judged by AI",
};

export const CAUSES: Record<QualityFinding["cause"], string> = {
  KNOWLEDGE_GAP: "Knowledge gap",
  AGENT_ERROR: "Agent error",
};

/** What a tool did, as a title and one line of detail. */
export function describeTool(event: ToolEvent): { title: string; detail: string } {
  const order = orderName(event.args.order_id);
  switch (event.code) {
    case "VERIFIED":
      return { title: `Looked up ${order}`, detail: "Phone digits matched. Customer verified." };
    case "NO_MATCH":
      return { title: `Could not verify ${order}`, detail: "The order ID and phone digits do not match." };
    case "NEED_PHONE_LAST4":
      return { title: `Held back ${order}`, detail: "Needs the last 4 phone digits first." };
    case "VERIFICATION_LOCKED":
      return { title: "Verification locked", detail: "Too many wrong attempts on this call." };
    case "INVALID_ORDER_ID":
      return { title: "Order ID not understood", detail: "Aria asks for it again." };
    case "NOT_VERIFIED":
      return { title: `Did not cancel ${order}`, detail: "The customer is not verified for this order." };
    case "CONFIRMATION_REQUIRED":
      return { title: `Asked before cancelling ${order}`, detail: "Waiting for a clear yes." };
    case "NOT_CANCELLABLE":
      return { title: `Refused to cancel ${order}`, detail: "Only orders in Processing can be cancelled." };
    case "ALREADY_CANCELLED":
      return { title: `${order} was already cancelled`, detail: "Nothing changed." };
    case "CANCELLED":
      return { title: `Cancelled ${order}`, detail: "The customer said yes." };
    case "TRANSFERRED":
      return { title: "Handed to a person", detail: "The details went with the call." };
    case "ALREADY_TRANSFERRED":
      return { title: "Handoff already made", detail: "Nothing changed." };
    case "SYSTEM_ERROR":
      return { title: "Order system did not respond", detail: "Aria offers a person instead of guessing." };
    default:
      return { title: event.tool, detail: event.code };
  }
}

/** Aria may pass "101" or "ord 101". Show it the way it is written in the orders list. */
function orderName(value: unknown): string {
  const digits = /\d{3}$/.exec(String(value ?? ""))?.[0];
  return digits ? `ORD-${digits}` : "the order";
}
