import { useState } from "react";
import type { Order } from "../../../server/domain/types.ts";
import { resetOrders } from "../lib/api.ts";
import { rupees } from "../lib/format.ts";
import type { Loaded } from "../lib/useLoad.ts";
import { Example } from "./Example.tsx";
import { EXAMPLES } from "./examples.ts";
import { Product } from "./Product.tsx";

interface Props {
  orders: Loaded<Order[]>;
  chosen: string;
  onChoose: (orderId: string) => void;
}

/** The six sample orders. Choosing one shows what to say. It updates live when Aria changes an order. */
export function OrdersPanel({ orders, chosen, onChoose }: Props) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function reset() {
    setBusy(true);
    setMessage(null);
    try {
      orders.setData(await resetOrders());
      setMessage("All six orders are back to the start.");
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="orders" aria-label="Sample orders">
      <div className="panel-head">
        <h2>Be a customer</h2>
        <button className="text-button" onClick={reset} disabled={busy}>Reset demo data</button>
      </div>
      <p className="panel-note" role="status">{message ?? "Pick an order to see what to say."}</p>
      {orders.error && (
        <div className="inline-error" role="alert">
          <p>{orders.error}</p>
          <button className="text-button" onClick={orders.reload}>Load orders again</button>
        </div>
      )}
      <ul>
        {orders.data?.map((order) => (
          <OrderRow key={order.id} order={order} open={order.id === chosen} onChoose={() => onChoose(order.id)} />
        ))}
      </ul>
    </section>
  );
}

function OrderRow({ order, open, onChoose }: { order: Order; open: boolean; onChoose: () => void }) {
  const example = EXAMPLES[order.id];
  return (
    <li className="order" data-status={order.status}>
      <button className="order-button" aria-pressed={open} onClick={onChoose}>
        <Product orderId={order.id} />
        <span className="order-text">
          <span className="order-codes"><b>{order.id}</b><b><small>Phone</small> {order.phoneLast4}</b></span>
          <span className="order-item">{order.item}</span>
          <span className="order-who">{order.customer}, {rupees(order.valueInr)} {order.payment}</span>
          <span className="order-status"><i aria-hidden="true" />{statusText(order)}</span>
        </span>
      </button>
      {open && example && (
        <p className="order-say"><span>{example.shows}</span> <Example say={example.say} /></p>
      )}
    </li>
  );
}

/** "Delivered 14 days ago" already says Delivered. Others need the status and the note. */
function statusText({ status, note }: Order): string {
  if (status === "Cancelled") return "Cancelled by Aria";
  if (note.startsWith(`${status} `)) return note;
  return `${status}, ${note.charAt(0).toLowerCase()}${note.slice(1)}`;
}
