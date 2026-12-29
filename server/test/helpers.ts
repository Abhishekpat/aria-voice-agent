import { SEED_ORDERS } from "../domain/seed-orders.ts";
import { newCallState, runTool, type CallState, type OrderStore } from "../domain/tools.ts";
import type { Order, OrderStatus, ToolResult } from "../domain/types.ts";

export class MemoryOrders implements OrderStore {
  orders = new Map<string, Order>(SEED_ORDERS.map((o) => [o.id, { ...o }]));
  async get(id: string) {
    const order = this.orders.get(id);
    return order ? { ...order } : null;
  }
  async cancelIfProcessing(id: string) {
    const order = this.orders.get(id);
    if (order?.status !== "Processing") return false;
    order.status = "Cancelled";
    return true;
  }
  setStatus(id: string, status: OrderStatus) {
    this.orders.get(id)!.status = status;
  }
}

/** A scripted caller: says a line, then the "model" calls a tool. */
export function testCall(store = new MemoryOrders()) {
  const state: CallState = newCallState();
  return {
    store,
    state,
    says(text: string) {
      state.customerTurn++;
      state.lastCustomerText = text;
    },
    tool(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
      return runTool(name, args, state, store);
    },
  };
}
