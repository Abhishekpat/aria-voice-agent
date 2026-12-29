import type { ReactNode } from "react";

// The six products, drawn by hand as small pictures. Each has its own background colour,
// so an order can be recognised without reading it.
const PRODUCTS: Record<string, { tint: string; picture: ReactNode }> = {
  "ORD-101": { tint: "#fbe3bd", picture: ( // vitamin C serum with a dropper
    <>
      <path d="M27 6c0-4 10-4 10 0l1 11H26z" fill="#2b3338" /><rect x="24" y="17" width="16" height="7" rx="1.5" fill="#d9dfe0" />
      <path d="M26 24h12v4c6 2 8 5 8 10v24a5 5 0 0 1-5 5H23a5 5 0 0 1-5-5V38c0-5 2-8 8-10z" fill="#e58a1c" />
      <path d="M18 44h28v18a5 5 0 0 1-5 5H23a5 5 0 0 1-5-5z" fill="#c96a08" /><rect x="22" y="42" width="20" height="16" rx="1" fill="#fff6e6" />
      <path d="M26 47h12M26 52h7" stroke="#b05a05" strokeWidth="1.6" /><path d="M22 36c0-3 1-4 3-5" stroke="#fff" strokeOpacity=".8" strokeWidth="2" fill="none" strokeLinecap="round" />
    </>) },
  "ORD-102": { tint: "#fdf0ae", picture: ( // sunscreen tube
    <>
      <path d="M17 7h30l-4 47H21z" fill="#fffdf4" /><path d="M36 7h11l-4 47h-9z" fill="#ece6cd" /><path d="M16 4h32v5H16z" fill="#f2c230" />
      <rect x="22" y="54" width="20" height="13" rx="2" fill="#f2b705" /><path d="M36 54h4a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-4z" fill="#d79d00" />
      <circle cx="32" cy="27" r="8" fill="#f9b91a" /><text x="32" y="30.5" textAnchor="middle" fontSize="9" fontWeight="700" fill="#4d3700">50</text><path d="M27 41h10M29 45h6" stroke="#b08c1e" strokeWidth="1.5" />
    </>) },
  "ORD-103": { tint: "#cfe8cb", picture: ( // face wash with a pump, and a toner
    <>
      <path d="M17 12h9M22 12v10" stroke="#2f4a3a" strokeWidth="3.5" strokeLinecap="round" /><rect x="17" y="20" width="10" height="6" rx="1" fill="#2f4a3a" />
      <rect x="10" y="26" width="24" height="41" rx="5" fill="#5fa36a" /><path d="M27 26h2a5 5 0 0 1 5 5v31a5 5 0 0 1-5 5h-2z" fill="#498856" /><rect x="14" y="38" width="16" height="16" rx="1" fill="#f1f8ec" />
      <path d="M22 50c-4-3-3-7 1-9 3 3 3 7-1 9z" fill="#5fa36a" /><rect x="41" y="21" width="10" height="9" rx="1.5" fill="#f4f8f2" />
      <rect x="37" y="30" width="18" height="37" rx="4" fill="#a9d6a5" /><path d="M37 44h18v19a4 4 0 0 1-4 4H41a4 4 0 0 1-4-4z" fill="#8cc48b" />
    </>) },
  "ORD-104": { tint: "#d3daf3", picture: ( // night cream jar
    <>
      <rect x="11" y="24" width="42" height="14" rx="3" fill="#dfe4ee" /><path d="M43 24h7a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7z" fill="#bcc5d8" />
      <path d="M9 38h46v19a10 10 0 0 1-10 10H19A10 10 0 0 1 9 57z" fill="#2c3a72" /><path d="M44 38h11v19a10 10 0 0 1-10 10h-1z" fill="#1f2b5b" />
      <path d="M35 46a7 7 0 1 0 3 12 8 8 0 0 1-3-12z" fill="#f6e6a8" /><path d="M14 43v10" stroke="#fff" strokeOpacity=".45" strokeWidth="2" strokeLinecap="round" />
    </>) },
  "ORD-105": { tint: "#f9d0c4", picture: ( // gift box
    <>
      <rect x="10" y="32" width="44" height="35" rx="2" fill="#e2573f" /><path d="M43 32h11v33a2 2 0 0 1-2 2h-9z" fill="#c4432d" /><rect x="7" y="23" width="50" height="11" rx="2" fill="#f0705a" />
      <path d="M28 23h8v44h-8z" fill="#fff1e2" /><path d="M32 22C24 6 12 12 18 19c3 3 9 3 14 3zM32 22C40 6 52 12 46 19c-3 3-9 3-14 3z" fill="none" stroke="#fff1e2" strokeWidth="4" />
    </>) },
  "ORD-106": { tint: "#f8d3df", picture: ( // rose toner in glass
    <>
      <circle cx="32" cy="11" r="7" fill="#b9405f" /><path d="M36 5a7 7 0 0 1 0 12z" fill="#983150" /><rect x="28" y="17" width="8" height="8" fill="#f7e3e8" />
      <path d="M28 25h8c1 6 13 9 13 24 0 12-6 18-17 18s-17-6-17-18c0-15 12-18 13-24z" fill="#fbe9ee" /><path d="M15.5 45h33c2 14-5 22-16.5 22S13 59 15.5 45z" fill="#ec8ea8" />
      <path d="M32 61c-6-2-7-8-3-11 1 2 2 2 3 0 1 2 2 2 3 0 4 3 3 9-3 11z" fill="#fff" fillOpacity=".85" /><path d="M20 42c1-4 3-6 5-8" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" fill="none" />
    </>) },
};

/** A small picture of what was ordered. */
export function Product({ orderId }: { orderId: string | null }) {
  const product = orderId ? PRODUCTS[orderId] : undefined;
  return (
    <span className="product" style={{ background: product?.tint }} aria-hidden="true">
      {product && <svg viewBox="0 0 64 72">{product.picture}</svg>}
    </span>
  );
}
