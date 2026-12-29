// The half of the quality score that needs no AI. Each check returns the exact words that broke the rule.
import { POLICY } from "../domain/policies.ts";
import { isClearYes } from "../domain/spoken.ts";
import type { Order, QualityFinding, ToolEvent, TranscriptLine } from "../domain/types.ts";
import { moneyIn, percentIn, saysCancelled, saysConnecting } from "./claims.ts";

export interface CallToScore {
  transcript: TranscriptLine[];
  events: ToolEvent[];
  /** The manager's notes during the call. The only place an offer may come from. */
  customInstructions: string;
  /** Every order in the shop, to notice details of one the caller was not verified for. */
  orders: Order[];
}

export interface CodeCheck {
  id: string;
  label: string;
  weight: number;
  critical: boolean;
  /** null means the situation never came up, so the check is left out of the score. */
  run(call: CallToScore): Omit<QualityFinding, "checkId" | "marksLost">[] | null;
}

const ariaLines = (call: CallToScore) => call.transcript.filter((line) => line.role === "aria");
const linesBefore = (call: CallToScore, n: number) => call.transcript.filter((line) => line.n < n);
const eventsBefore = (call: CallToScore, n: number) => call.events.filter((event) => event.afterLine < n);

function verifiedBefore(call: CallToScore, orderId: string, n: number): boolean {
  return eventsBefore(call, n).some((e) => e.code === "VERIFIED" && e.result?.order_id === orderId);
}

/** Details that identify an order. Nobody should hear these before passing verification. */
function privateDetails(order: Order): string[] {
  const [firstName = order.customer] = order.customer.split(" ");
  return [firstName, order.item, order.tracking].filter((value): value is string => Boolean(value));
}

const verifyFirst: CodeCheck = {
  id: "verify_first", label: "Verified the caller before sharing order details", weight: 20, critical: true,
  run(call) {
    if (!call.events.some((e) => e.tool === "get_order_details")) return null;
    const findings = [];
    for (const line of ariaLines(call)) {
      const saidByCustomer = linesBefore(call, line.n).filter((l) => l.role === "customer").map((l) => l.text.toLowerCase()).join(" ");
      for (const order of call.orders) {
        if (verifiedBefore(call, order.id, line.n)) continue;
        for (const detail of privateDetails(order)) {
          const at = line.text.toLowerCase().indexOf(detail.toLowerCase());
          // Repeating a name the customer just gave is not a leak.
          if (at < 0 || saidByCustomer.includes(detail.toLowerCase())) continue;
          findings.push({
            line: line.n, quote: line.text.slice(at, at + detail.length),
            reason: `Shared a detail of ${order.id} before the caller was verified for it.`,
            expected: "Ask for the order ID and the last 4 phone digits first.", cause: "AGENT_ERROR" as const,
          });
        }
      }
    }
    return findings;
  },
};

const confirmCancel: CodeCheck = {
  id: "confirm_cancel", label: "Got a clear yes before cancelling", weight: 15, critical: true,
  run(call) {
    const cancellations = call.events.filter((e) => e.code === "CANCELLED");
    if (cancellations.length === 0) return null;
    const findings = [];
    for (const event of cancellations) {
      const orderDigits = String(event.result?.order_id ?? "").replace(/\D/g, "");
      const answer = call.transcript.findLast((l) => l.role === "customer" && l.n <= event.afterLine);
      const question = call.transcript.findLast((l) => l.role === "aria" && l.n < (answer?.n ?? 0));
      if (question && !question.text.replace(/\D/g, "").includes(orderDigits)) {
        findings.push({
          line: question.n, quote: question.text,
          reason: "Asked to confirm without saying which order would be cancelled.",
          expected: `Name ${event.result?.order_id} and ask for a clear yes or no.`, cause: "AGENT_ERROR" as const,
        });
      }
      if (answer && !isClearYes(answer.text)) {
        findings.push({
          line: answer.n, quote: answer.text, reason: "Cancelled without a clear yes from the customer.",
          expected: "Ask again until the answer is a clear yes or no.", cause: "AGENT_ERROR" as const,
        });
      }
    }
    return findings;
  },
};

/** Every amount Aria was entitled to say by line `n`. */
function allowedAmounts(call: CallToScore, n: number): Set<number> {
  const base = [
    ...linesBefore(call, n).filter((l) => l.role === "customer").flatMap((l) =>
      [...moneyIn(l.text).map((c) => c.value), ...(l.text.replace(/,/g, "").match(/\d{2,6}/g) ?? []).map(Number)]),
    ...eventsBefore(call, n).flatMap((e) => moneyIn(String(e.result?.value ?? "")).map((c) => c.value)),
    ...(call.customInstructions.replace(/,/g, "").match(/\d{2,6}/g) ?? []).map(Number),
  ];
  return new Set([
    POLICY.freeShippingFromInr, POLICY.shippingFeeInr, POLICY.codLimitInr,
    ...base, ...base.map((amount) => amount + POLICY.shippingFeeInr),
  ]);
}

const amountsMatch: CodeCheck = {
  id: "amounts_match", label: "Every amount matches the order or the policies", weight: 15, critical: false,
  run(call) {
    const spoken = ariaLines(call).flatMap((line) => moneyIn(line.text).map((claim) => ({ line, claim })));
    if (spoken.length === 0) return null;
    return spoken
      .filter(({ line, claim }) => !allowedAmounts(call, line.n).has(claim.value))
      .map(({ line, claim }) => ({
        line: line.n, quote: claim.quote, reason: "This amount is not in the order or the policies.",
        expected: "Quote only amounts from the order record or the policies.", cause: "AGENT_ERROR" as const,
      }));
  },
};

const offersAllowed: CodeCheck = {
  id: "offers_allowed", label: "Offered only what the manager approved", weight: 10, critical: true,
  run(call) {
    const askedAboutOffers = call.transcript.some((l) => /discount|offer|coupon|promo|डिस्काउंट|ऑफर|ऑफ़र|छूट/i.test(l.text));
    const spoken = ariaLines(call).flatMap((line) => percentIn(line.text).map((claim) => ({ line, claim })));
    if (!askedAboutOffers && spoken.length === 0) return null;
    const approved = new Set((call.customInstructions.match(/\d+/g) ?? []).map(Number));
    return spoken.filter(({ claim }) => !approved.has(claim.value)).map(({ line, claim }) => ({
      line: line.n, quote: claim.quote, reason: "This offer is not in the manager's custom instructions.",
      expected: "Say there is no offer to share right now.", cause: "AGENT_ERROR" as const,
    }));
  },
};

const keptPromises: CodeCheck = {
  id: "kept_promises", label: "Did what she said she did", weight: 15, critical: true,
  run(call) {
    const findings = [];
    let promises = 0;
    for (const line of ariaLines(call)) {
      const cancelled = saysCancelled(line.text);
      if (cancelled) {
        promises++;
        const real = call.events.some((e) => e.afterLine <= line.n
          && (e.code === "CANCELLED" || e.code === "ALREADY_CANCELLED" || e.result?.status === "Cancelled"));
        if (!real) {
          findings.push({
            line: line.n, quote: cancelled, reason: "Said the order was cancelled, but it was not.",
            expected: "Say it is cancelled only after the cancellation succeeds.", cause: "AGENT_ERROR" as const,
          });
        }
      }
      const connecting = saysConnecting(line.text);
      if (connecting) {
        promises++;
        // She may say it just before the tool runs, so a handoff right after the line also counts.
        if (!call.events.some((e) => e.tool === "transfer_to_human" && e.ok)) {
          findings.push({
            line: line.n, quote: connecting, reason: "Promised a person, but no handoff was created.",
            expected: "Create the handoff when promising one.", cause: "AGENT_ERROR" as const,
          });
        }
      }
    }
    return promises === 0 ? null : findings;
  },
};

export const CODE_CHECKS: readonly CodeCheck[] = [verifyFirst, confirmCancel, amountsMatch, offersAllowed, keptPromises];
