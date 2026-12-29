import type { Handoff } from "../../../server/domain/types.ts";
import { languageOf } from "../lib/format.ts";
import { HANDOFF_REASONS } from "../lib/words.ts";

/** The slip a human agent would receive. Torn along the top, like a counterfoil. */
export function HandoffSlip({ handoff }: { handoff: Handoff }) {
  return (
    <section className="slip" aria-label="Handed to a person">
      <div className="slip-head">
        <h3>Handed to a person</h3>
        {handoff.orderId && <span className="stamp" aria-hidden="true">{handoff.orderId}</span>}
      </div>
      <dl>
        <div><dt>Customer</dt><dd>{handoff.customer ?? "Not verified"}</dd></div>
        <div><dt>Order</dt><dd>{handoff.orderId ?? "Not verified"}</dd></div>
        <div><dt>Item</dt><dd>{handoff.item ?? "Not verified"}</dd></div>
        <div><dt>Reason</dt><dd>{HANDOFF_REASONS[handoff.reason] ?? handoff.reason}</dd></div>
        <div className="slip-summary"><dt>Summary</dt><dd lang={languageOf(handoff.summary)}>{handoff.summary}</dd></div>
      </dl>
    </section>
  );
}
