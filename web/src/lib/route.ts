import { useEffect, useState } from "react";

// The page lives in the part of the address after "#", so refresh and Back work
// without a router library or any server rules.
export type Route =
  | { page: "call" }
  | { page: "history"; callId: string | null }
  | { page: "quality"; callId: string | null };

export function parseRoute(hash: string): Route {
  const [page, id] = hash.replace(/^#\/?/, "").split("/");
  const callId = id ? decodeURIComponent(id) : null;
  if (page === "history") return { page, callId };
  if (page === "quality") return { page, callId };
  return { page: "call" };
}

export function goTo(path: string): void {
  window.location.hash = path;
}

export function useRoute(): Route {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const update = () => setHash(window.location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return parseRoute(hash);
}
