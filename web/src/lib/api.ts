import type { AppConfig, CallDetail, CallListItem } from "../../../server/protocol.ts";
import type { Order, QualityReport } from "../../../server/domain/types.ts";

/** Its message is always a sentence we can show on screen. */
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

async function request(path: string, method: "GET" | "POST" = "GET", timeoutMs = 10_000): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, { method, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    throw new ApiError(
      timedOut
        ? "The server took too long to answer. Try again."
        : "Cannot reach the server. Check that it is running, then try again.",
    );
  }
  if (!response.ok) {
    // The server sends { error: "sentence" }. A proxy in between may not, so do not rely on it.
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    const message = typeof body?.error === "string"
      ? body.error
      : `The server answered with an error (${response.status}). Try again.`;
    throw new ApiError(message, response.status);
  }
  return response;
}

async function json<T>(response: Promise<Response>): Promise<T> {
  return (await (await response).json()) as T;
}

export const getConfig = () => json<AppConfig>(request("/api/config"));
export const getOrders = () => json<Order[]>(request("/api/orders"));
export const resetOrders = () => json<Order[]>(request("/api/orders/reset", "POST"));
export const getCalls = () => json<CallListItem[]>(request("/api/calls"));
export const getCall = (id: string) => json<CallDetail>(request(`/api/calls/${encodeURIComponent(id)}`));

/** An AI reads the whole call again, so this one may be slow. */
export const scoreAgain = (id: string) =>
  json<QualityReport>(request(`/api/calls/${encodeURIComponent(id)}/score`, "POST", 60_000));

export async function getStrip(id: string): Promise<Uint8Array | null> {
  try {
    const response = await request(`/api/calls/${encodeURIComponent(id)}/strip`);
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null; // the call has no strip
    throw error;
  }
}

export async function getVoicePreview(voiceId: string, speed: number): Promise<Blob> {
  const path = `/api/voices/${encodeURIComponent(voiceId)}/preview?speed=${speed}`;
  return (await request(path, "GET", 20_000)).blob();
}
