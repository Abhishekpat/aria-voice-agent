import type { Order } from "./types.ts";

// The six orders from Section 5 of the brief. "Reset demo data" restores exactly this.
export const SEED_ORDERS: readonly Order[] = [
  {
    id: "ORD-101", customer: "Priya Sharma", phoneLast4: "4321",
    item: "Vitamin C Serum (30ml)", valueInr: 699, payment: "Prepaid",
    status: "Out for Delivery", courier: "BlueDart", tracking: "BD-982103",
    note: "Expected by 6 PM today", deliveredHoursAgo: null,
  },
  {
    id: "ORD-102", customer: "Rahul Verma", phoneLast4: "8890",
    item: "Hydrating Sunscreen SPF 50", valueInr: 499, payment: "Prepaid",
    status: "Delivered", courier: "Delhivery", tracking: "DL-441029",
    note: "Delivered 14 days ago", deliveredHoursAgo: 14 * 24,
  },
  {
    id: "ORD-103", customer: "Ananya Patel", phoneLast4: "1177",
    item: "Green Tea Face Wash + Toner", valueInr: 850, payment: "COD",
    status: "Processing", courier: null, tracking: null,
    note: "Ordered 3 hours ago", deliveredHoursAgo: null,
  },
  {
    id: "ORD-104", customer: "Karan Mehta", phoneLast4: "5602",
    item: "Night Repair Cream", valueInr: 1250, payment: "Prepaid",
    status: "Delivered", courier: "BlueDart", tracking: "BD-982377",
    note: "Delivered 3 days ago", deliveredHoursAgo: 3 * 24,
  },
  {
    id: "ORD-105", customer: "Sneha Iyer", phoneLast4: "7345",
    item: "Skincare Gift Box", valueInr: 2799, payment: "Prepaid",
    status: "Shipped", courier: "Delhivery", tracking: "DL-441506",
    note: "Expected in 2 days", deliveredHoursAgo: null,
  },
  {
    id: "ORD-106", customer: "Imran Khan", phoneLast4: "2468",
    item: "Rose Toner (glass bottle)", valueInr: 450, payment: "COD",
    status: "Delivered", courier: "BlueDart", tracking: "BD-982410",
    note: "Delivered yesterday", deliveredHoursAgo: 24,
  },
];
