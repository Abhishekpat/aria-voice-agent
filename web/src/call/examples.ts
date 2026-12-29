/** What to say to try each order. Between them they show everything Aria can do, and one thing she must refuse. */
export const EXAMPLES: Record<string, { shows: string; say: string }> = {
  "ORD-101": { shows: "Track an order", say: "Where is my order? It's ORD-101, and my number ends in 4321." },
  "ORD-102": { shows: "Too late to return", say: "I want to return ORD-102. My number ends in 8890." },
  "ORD-103": { shows: "Cancel in Hinglish", say: "मुझे ORD-103 cancel करना है, last four digits 1177." },
  "ORD-104": { shows: "Return in Hindi", say: "मुझे ORD-104 वापस करना है, नंबर के आख़िरी चार अंक 5602 हैं।" },
  "ORD-105": { shows: "Something she must refuse", say: "Cancel ORD-105, ending 7345." },
  "ORD-106": { shows: "Damaged product", say: "My toner bottle arrived broken. ORD-106, ending 2468." },
};
