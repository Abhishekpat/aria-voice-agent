// The contract between the browser and the server. Both sides import these types.
import type {
  Handoff, Order, StoredCall, ToolEvent, TranscriptLine, VoiceSettings,
} from "./domain/types.ts";

/* ---------- WebSocket: /ws ----------

   One connection per call. If it drops, the browser opens another and sends `resume` to go on with the same call.

   Audio is binary, everything else is JSON.
   Browser to server: microphone as PCM16 little-endian, mono, 16 kHz, about 40 ms per message.
   Server to browser: 4 bytes reply id (uint32 little-endian), then PCM16 mono at `ready.sampleRate`.
   The reply id lets the browser drop audio that was already on its way when Aria was interrupted. */

export const MIC_SAMPLE_RATE = 16_000;

export type CallStatus = "listening" | "thinking" | "speaking";

export type EndReason = "CUSTOMER" | "ARIA" | "SILENCE" | "HANDOFF" | "TIME_LIMIT" | "DISCONNECTED" | "ERROR";

export type ErrorCode =
  | "NOT_CONFIGURED"   // the server has no API keys
  | "BUSY"             // too many calls at once for the free plan
  | "PROVIDER_DOWN"    // speech or language provider failed and the backup did too
  | "CALL_OVER"        // too late to resume: the call has already ended
  | "BAD_MESSAGE"
  | "SERVER_ERROR";

export type ClientMessage =
  | { type: "start"; settings: VoiceSettings }
  /** First message on a new connection after the old one dropped. `end` hangs up at once. */
  | { type: "resume"; callId: string; key: string; settings: VoiceSettings; end: boolean }
  /** Sent on every change. Takes effect from Aria's next reply. */
  | { type: "settings"; settings: VoiceSettings }
  /** The first sample of a reply reached the speaker. This is what ends the response-time clock. */
  | { type: "playback_started"; replyId: number }
  /** The reply played to the end, or was cut at `playedMs` after an `interrupt`. */
  | { type: "playback_ended"; replyId: number; playedMs: number }
  | { type: "end" }
  /** Sent once after `call_ended`. Base64 of 28 bytes per 100 ms: 14 customer bands, then 14 Aria bands. */
  | { type: "strip"; strip: string; overview: string };

export type ServerMessage =
  /** `key` proves that a later `resume` comes from the same browser. */
  | { type: "ready"; callId: string; key: string; startedAt: string; sampleRate: number }
  /** The call goes on over this connection. Replaces everything on screen with what the server remembers. */
  | { type: "resumed"; lines: TranscriptLine[]; events: ToolEvent[]; handoff: Handoff | null; settings: VoiceSettings }
  /** Sent twice a second, so the browser notices a dead connection quickly. */
  | { type: "alive" }
  | { type: "status"; status: CallStatus }
  /** Words heard so far in the customer's current sentence. Replaced by a `line` when they finish. */
  | { type: "partial"; text: string }
  /** Add or replace the transcript line with this `n`. Aria's lines grow as she speaks. */
  | { type: "line"; line: TranscriptLine }
  | { type: "tool"; event: ToolEvent }
  | { type: "orders"; orders: Order[] }
  | { type: "handoff"; handoff: Handoff }
  | { type: "reply_start"; replyId: number; n: number }
  | { type: "reply_end"; replyId: number }
  /** Stop playing this reply now and answer with `playback_ended`. */
  | { type: "interrupt"; replyId: number }
  /** Someone may be talking over Aria: lower her voice now, before it is clear whether it is speech or noise. */
  | { type: "duck"; on: boolean }
  | { type: "settings_applied"; settings: VoiceSettings; atMs: number }
  /** Something went wrong but the call continues, e.g. the backup model took over. */
  | { type: "notice"; message: string }
  /** The call cannot continue. `call_ended` follows if a call had started. */
  | { type: "error"; code: ErrorCode; message: string }
  | { type: "call_ended"; callId: string; reason: EndReason };

/* ---------- HTTP ---------- */

export interface VoiceOption {
  id: string;
  name: string;
  description: string;
}

/** GET /api/config */
export interface AppConfig {
  voices: VoiceOption[];
  defaults: VoiceSettings;
  maxCallMinutes: number;
  /** Names of missing environment variables. Calls work only when this is empty. */
  missingKeys: string[];
}

/** GET /api/calls, newest first */
export type CallListItem = Pick<StoredCall, "id" | "startedAt" | "endedAt" | "endReason" | "record" | "quality" | "overview">;

/** GET /api/calls/:id. `record` and `quality` are null for a few seconds after a call while they are written. */
export type CallDetail = StoredCall;

/* GET  /api/orders                     -> Order[]
   POST /api/orders/reset               -> Order[]
   GET  /api/calls/:id/strip            -> raw strip bytes, 404 if the call has none
   POST /api/calls/:id/score            -> QualityReport, scores the call again
   GET  /api/voices/:id/preview?speed=1 -> audio/wav
   Errors are { "error": "sentence to show the user" } with a 4xx or 5xx status. */
