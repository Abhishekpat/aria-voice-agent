import { useState } from "react";
import type { Order } from "../../../server/domain/types.ts";
import { resetOrders } from "../lib/api.ts";
import { rupees } from "../lib/format.ts";
import type { Loaded } from "../lib/useLoad.ts";

/** The six sample orders, for reading aloud. It updates live when Aria changes one. */
export function OrdersPanel({ orders }: { orders: Loaded<Order[]> }) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function reset() {
    setBusy(true);
    setMessage(null);
    try {
      orders.setData(await resetOrders());
      setMessage("Demo data is back to the start.");
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="orders" aria-label="Sample orders">
      <div className="panel-head">
        <h2>Orders</h2>
        <button className="text-button" onClick={reset} disabled={busy}>Reset demo data</button>
      </div>
      <p className="panel-note" role="status">{message ?? "Read an ID and its 4 digits aloud."}</p>
      {orders.error && (
        <div className="inline-error" role="alert">
          <p>{orders.error}</p>
          <button className="text-button" onClick={orders.reload}>Load orders again</button>
        </div>
      )}
      <ul>
        {orders.data?.map((order) => <OrderRow key={order.id} order={order} />)}
      </ul>
    </section>
  );
}

function OrderRow({ order }: { order: Order }) {
  const cancelled = order.status === "Cancelled";
  return (
    <li className={cancelled ? "order order-cancelled" : "order"}>
      <div className="order-id"><b>{order.id}</b><span>{order.customer}</span><b title="Last 4 phone digits">{order.phoneLast4}</b></div>
      <div className="order-item"><span>{order.item}</span><span>{rupees(order.valueInr)} {order.payment}</span></div>
      <div className="order-status">
        <b>{order.status}</b>
        <span>{cancelled ? "Cancelled by Aria" : withoutRepeat(order)}</span>
      </div>
    </li>
  );
}

/** "Delivered, Delivered 14 days ago" says it twice. */
function withoutRepeat({ status, note }: Order): string {
  const rest = note.startsWith(`${status} `) ? note.slice(status.length + 1) : note;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
