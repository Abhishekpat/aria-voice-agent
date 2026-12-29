// Shared vocabulary for the whole app. The web client imports these as types too.

export type OrderStatus =
  | "Processing"
  | "Shipped"
  | "Out for Delivery"
  | "Delivered"
  | "Cancelled";

export interface Order {
  id: string;
  customer: string;
  phoneLast4: string;
  item: string;
  valueInr: number;
  payment: "Prepaid" | "COD";
  status: OrderStatus;
  courier: string | null;
  tracking: string | null;
  /** Human wording from the brief, e.g. "Delivered 14 days ago". */
  note: string;
  /**
   * Hours since delivery, or null if not delivered. Stored as an age, not a date,
   * so "delivered yesterday" is still true whenever the demo is opened.
   */
  deliveredHoursAgo: number | null;
}

export type ToolName = "get_order_details" | "cancel_order" | "transfer_to_human";

export type HandoffReason =
  | "DAMAGED_PRODUCT"
  | "CUSTOMER_REQUEST"
  | "NOT_COVERED_BY_POLICY"
  | "VERIFICATION_FAILED";

export interface Handoff {
  customer: string | null;
  orderId: string | null;
  item: string | null;
  reason: HandoffReason;
  summary: string;
  at: number;
}

export interface ToolEvent {
  tool: ToolName;
  args: Record<string, unknown>;
  ok: boolean;
  code: string;
  at: number;
}

/** What a tool hands back to the model. `say` is guidance, never a script. */
export interface ToolResult {
  ok: boolean;
  code: string;
  say: string;
  data?: Record<string, unknown>;
}
