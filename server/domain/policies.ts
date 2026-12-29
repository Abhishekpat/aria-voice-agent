import type { Order } from "./types.ts";

// The numbers live here once. The prompt text and the code checks both read them,
// so what Aria says and what the tools allow cannot drift apart.
export const POLICY = {
  freeShippingFromInr: 499,
  shippingFeeInr: 50,
  deliveryDays: "3 to 5 business days",
  returnWindowDays: 7,
  damageWindowHours: 48,
  codLimitInr: 2500,
} as const;

export const POLICY_TEXT = `
SHIPPING: Free on orders of ₹${POLICY.freeShippingFromInr} and above. Below ₹${POLICY.freeShippingFromInr}, shipping is ₹${POLICY.shippingFeeInr}. Delivery takes ${POLICY.deliveryDays}.
RETURNS: Accepted within ${POLICY.returnWindowDays} days of delivery, only for unopened, unused items in original packaging.
DAMAGED OR DEFECTIVE: Must be reported within ${POLICY.damageWindowHours} hours of delivery, with photos, for a replacement.
CANCELLATION: Allowed only while the order is in Processing. Once it is Shipped or Out for Delivery it cannot be cancelled, but the customer may refuse it at the door.
CASH ON DELIVERY (COD): Available only for orders of ₹${POLICY.codLimitInr} or less. An order above ₹${POLICY.codLimitInr} cannot be COD at all. When the courier brings a COD order, the customer can pay at the door by cash or by UPI; both are accepted. Paying by UPI at the door is still COD, so it has the same ₹${POLICY.codLimitInr} limit.
DISCOUNTS: Mention an offer only if the manager has added it in the manager's notes.
SKIN AND HEALTH: No medical advice. Suggest speaking to a doctor.
`.trim();

export interface Eligibility {
  shipping: string;
  can_cancel: boolean;
  can_refuse_at_door: boolean;
  return_window: "OPEN" | "CLOSED" | "NOT_DELIVERED";
  return_days_left: number | null;
  damage_window: "OPEN" | "CLOSED" | "NOT_DELIVERED";
}

/** Sums are done here so the model never has to work out "is 14 days more than 7?" or "is ₹850 above ₹499?". */
export function eligibilityFor(order: Order): Eligibility {
  const hours = order.status === "Delivered" ? order.deliveredHoursAgo : null;
  const windowHours = POLICY.returnWindowDays * 24;
  return {
    shipping: order.valueInr >= POLICY.freeShippingFromInr ? "FREE" : `₹${POLICY.shippingFeeInr}`,
    can_cancel: order.status === "Processing",
    can_refuse_at_door: order.status === "Shipped" || order.status === "Out for Delivery",
    return_window: hours === null ? "NOT_DELIVERED" : hours <= windowHours ? "OPEN" : "CLOSED",
    return_days_left:
      hours !== null && hours <= windowHours ? Math.floor((windowHours - hours) / 24) : null,
    damage_window:
      hours === null ? "NOT_DELIVERED" : hours <= POLICY.damageWindowHours ? "OPEN" : "CLOSED",
  };
}
