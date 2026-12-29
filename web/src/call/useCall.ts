import { useEffect, useReducer, useRef } from "react";
import type { Order, VoiceSettings } from "../../../server/domain/types.ts";
import { CallSession } from "./session.ts";
import { callReducer, IDLE, type CallState } from "./state.ts";

/** The server ignores sounds like "hmm" and never turns them into a line, so an old partial is removed. */
const PARTIAL_EXPIRES_MS = 5_000;

interface Handlers {
  onOrders: (orders: Order[]) => void;
  onEnded: (callId: string) => void;
}

export interface Call {
  state: CallState;
  start: (settings: VoiceSettings) => void;
  end: () => void;
  updateSettings: (settings: VoiceSettings) => void;
  dismiss: () => void;
}

/** Connects a CallSession to the screen. It lives at the top of the app, so a call survives changing pages. */
export function useCall(handlers: Handlers): Call {
  const [state, dispatch] = useReducer(callReducer, IDLE);
  const session = useRef<CallSession | null>(null);
  const latestHandlers = useRef(handlers);
  latestHandlers.current = handlers;

  useEffect(() => {
    if (!state.partial) return;
    const timer = window.setTimeout(() => dispatch({ type: "partial", text: "" }), PARTIAL_EXPIRES_MS);
    return () => window.clearTimeout(timer);
  }, [state.partial]);

  function start(settings: VoiceSettings) {
    if (session.current) return; // a double click must not start two calls
    const call = new CallSession(settings, (event) => {
      dispatch(event);
      if (event.type === "orders") latestHandlers.current.onOrders(event.orders);
      if (event.type === "call_ended") latestHandlers.current.onEnded(event.callId);
      if (event.type === "closed") session.current = null;
    });
    session.current = call;
    void call.start();
  }

  return {
    state,
    start,
    end: () => session.current?.end(),
    updateSettings: (settings) => session.current?.updateSettings(settings),
    dismiss: () => dispatch({ type: "dismiss" }),
  };
}
