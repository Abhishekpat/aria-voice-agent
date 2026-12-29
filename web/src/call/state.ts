// What the Live call screen shows, and how each event changes it. No side effects here.
import type { CallStatus } from "../../../server/protocol.ts";
import type { Handoff, ToolEvent, TranscriptLine, VoiceSettings } from "../../../server/domain/types.ts";
import type { Problem } from "../lib/problems.ts";
import type { Voices } from "../audio/voices.ts";
import type { CallEvent, Phase } from "./session.ts";

export interface CallState {
  phase: Phase;
  callId: string | null;
  startedAt: number | null;
  /** How long the finished call was. Null before and during a call. */
  lengthMs: number | null;
  status: CallStatus;
  lines: TranscriptLine[];
  /** What the customer is saying right now. */
  partial: string;
  events: ToolEvent[];
  handoff: Handoff | null;
  voices: Voices | null;
  /** Settings the server last confirmed, and the ones we last sent. Different means "on their way". */
  applied: { settings: VoiceSettings; before: VoiceSettings; atMs: number } | null;
  confirmed: VoiceSettings | null;
  sent: VoiceSettings | null;
  problem: Problem | null;
  notice: string | null;
}

export const IDLE: CallState = {
  phase: "idle", callId: null, startedAt: null, lengthMs: null, status: "listening", lines: [], partial: "", events: [],
  handoff: null, voices: null, applied: null, confirmed: null, sent: null, problem: null, notice: null,
};

export type CallAction = CallEvent | { type: "dismiss" };

export function callReducer(state: CallState, action: CallAction): CallState {
  switch (action.type) {
    case "phase":
      // A new call clears the previous one.
      return action.phase === "asking" ? { ...IDLE, phase: "asking" } : { ...state, phase: action.phase };
    case "live":
      return {
        ...state, callId: action.callId, startedAt: action.startedAt, voices: action.voices,
        confirmed: action.settings, sent: action.settings,
      };
    case "resumed":
      return {
        ...state, lines: action.lines, events: action.events, handoff: action.handoff, partial: "", status: "listening",
        confirmed: action.settings, sent: action.settings,
      };
    case "status":
      return { ...state, status: action.status };
    case "partial":
      return { ...state, partial: action.text };
    case "line":
      return {
        ...state,
        lines: putLine(state.lines, action.line),
        partial: action.line.role === "customer" ? "" : state.partial,
      };
    case "tool":
      return { ...state, events: [...state.events, action.event] };
    case "handoff":
      return { ...state, handoff: action.handoff };
    case "settings_sent":
      return { ...state, sent: action.settings };
    case "settings_applied":
      return {
        ...state, confirmed: action.settings,
        applied: { settings: action.settings, before: state.confirmed ?? action.settings, atMs: action.atMs },
      };
    case "notice":
      return { ...state, notice: action.message };
    case "problem":
      return { ...state, problem: action.problem };
    case "dismiss":
      return { ...state, problem: null, notice: null };
    case "closed":
      return { ...state, voices: null, partial: "", lengthMs: action.lengthMs };
    default:
      return state; // the session handles the rest itself
  }
}

/** Adds the line, or replaces the one with the same number: Aria's lines grow as she speaks. */
function putLine(lines: TranscriptLine[], line: TranscriptLine): TranscriptLine[] {
  const others = lines.filter((existing) => existing.n !== line.n);
  return [...others, line].sort((a, b) => a.n - b.n);
}
