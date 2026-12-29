import type { Handoff } from "../../../server/domain/types.ts";
import { languageOf } from "../lib/format.ts";
import { HANDOFF_REASONS } from "../lib/words.ts";
import { Product } from "./Product.tsx";

/** What the person taking over would see. */
export function HandoffSlip({ handoff }: { handoff: Handoff }) {
  return (
    <section className="slip" aria-label="Handed to a person">
      <div className="slip-head">
        <Product orderId={handoff.orderId} />
        <h3>Handed to a person</h3>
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
