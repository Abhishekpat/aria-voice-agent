// Shared vocabulary for the whole app. The web client imports these as types too.

export type OrderStatus =
  | "Processing"
  | "Shipped"
  | "Out for Delivery"
  | "Delivered"
  | "Cancelled";

export interface Order {
  id: string;
  customer: string;
  phoneLast4: string;
  item: string;
  valueInr: number;
  payment: "Prepaid" | "COD";
  status: OrderStatus;
  courier: string | null;
  tracking: string | null;
  /** Human wording from the brief, e.g. "Delivered 14 days ago". */
  note: string;
  /**
   * Hours since delivery, or null if not delivered. Stored as an age, not a date,
   * so "delivered yesterday" is still true whenever the demo is opened.
   */
  deliveredHoursAgo: number | null;
}

export type ToolName = "get_order_details" | "cancel_order" | "transfer_to_human";

export type HandoffReason =
  | "DAMAGED_PRODUCT"
  | "CUSTOMER_REQUEST"
  | "NOT_COVERED_BY_POLICY"
  | "VERIFICATION_FAILED";

export interface Handoff {
  customer: string | null;
  orderId: string | null;
  item: string | null;
  reason: HandoffReason;
  summary: string;
  at: number;
}

export interface ToolEvent {
  tool: ToolName;
  args: Record<string, unknown>;
  ok: boolean;
  code: string;
  at: number;
}

/** What a tool hands back to the model. `say` is guidance, never a script. */
export interface ToolResult {
  ok: boolean;
  code: string;
  say: string;
  data?: Record<string, unknown>;
}

export type Tone = "Friendly" | "Formal" | "Empathetic";
export type LanguageSetting = "Auto" | "English" | "Hindi" | "Hinglish";
export type SpokenLanguage = "English" | "Hindi" | "Hinglish";
export type ReplyLength = "Short" | "Detailed";

/** Everything the manager can change in the control panel. */
export interface VoiceSettings {
  speed: number;
  tone: Tone;
  voice: string;
  language: LanguageSetting;
  replyLength: ReplyLength;
  customInstructions: string;
}

export interface TranscriptLine {
  /** Position in the call. The quality score points at lines by this number. */
  n: number;
  role: "customer" | "aria";
  text: string;
  /** Milliseconds since the call started. */
  atMs: number;
  /** Aria only: from the customer finishing to her audio starting. */
  latencyMs?: number;
  /** Aria only: the customer talked over her, and `text` is what was heard. */
  interrupted?: boolean;
  /** Aria only: the settings this reply was spoken with. */
  speed?: number;
  tone?: Tone;
}

export type Intent =
  | "ORDER_STATUS" | "CANCEL_ORDER" | "RETURN_REQUEST" | "DAMAGED_PRODUCT"
  | "POLICY_QUESTION" | "HUMAN_REQUEST" | "OTHER";
export type Resolution = "RESOLVED" | "HANDED_OFF" | "UNRESOLVED";
export type Sentiment = "POSITIVE" | "NEUTRAL" | "NEGATIVE";

/** The structured record, with the field names used in the brief. */
export interface CallRecord {
  call_id: string;
  customer_intent: Intent;
  order_id: string | null;
  customer_verified: boolean;
  resolution_status: Resolution;
  tools_used: ToolName[];
  handed_off_to_human: boolean;
  language: SpokenLanguage;
  customer_sentiment: Sentiment;
  voice_settings: { speed: number; tone: Tone; reply_length: ReplyLength };
  call_summary: string;
}

export interface StoredCall {
  id: string;
  startedAt: string;
  endedAt: string | null;
  endReason: string | null;
  transcript: TranscriptLine[];
  events: ToolEvent[];
  handoff: Handoff | null;
  record: CallRecord | null;
}
