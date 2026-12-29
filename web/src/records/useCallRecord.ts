import { useEffect, useState } from "react";
import type { CallDetail, CallListItem } from "../../../server/protocol.ts";
import { getCall } from "../lib/api.ts";

const ASK_EVERY_MS = 1_500;
const GIVE_UP_MS = 30_000;

/** True just after a call, while the server is still writing the record and the score. */
export function isBeingWritten(call: Pick<CallListItem, "endedAt" | "record" | "quality">): boolean {
  if (call.record && call.quality) return false;
  return call.endedAt !== null && Date.now() - Date.parse(call.endedAt) < GIVE_UP_MS;
}

export interface CallRecordState {
  call: CallDetail | null;
  error: string | null;
  /** The record or score did not arrive in time. */
  gaveUp: boolean;
  retry: () => void;
}

/** Loads one call, and keeps asking until its record and score are written. */
export function useCallRecord(id: string): CallRecordState {
  const [call, setCall] = useState<CallDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    let timer: number | undefined;
    const startedAt = Date.now();
    setError(null);
    setGaveUp(false);

    async function ask() {
      try {
        const latest = await getCall(id);
        if (!current) return;
        setCall(latest);
        if (latest.record && latest.quality) return;
        const isOld = latest.endedAt !== null && !isBeingWritten(latest);
        if (isOld || Date.now() - startedAt > GIVE_UP_MS) return setGaveUp(true);
        timer = window.setTimeout(ask, ASK_EVERY_MS);
      } catch (problem) {
        if (current) setError((problem as Error).message);
      }
    }
    void ask();
    return () => { current = false; window.clearTimeout(timer); };
  }, [id, attempt]);

  return { call, error, gaveUp, retry: () => setAttempt((n) => n + 1) };
}
