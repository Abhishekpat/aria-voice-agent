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
  /** The last transcript line when the tool ran, so the screen and the score can place it. */
  afterLine: number;
  /** What the tool returned. The score compares Aria's words with this. */
  result?: Record<string, unknown>;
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
  quality: QualityReport | null;
  /** 120 columns x 2 lanes (customer, Aria) of loudness, base64. Draws the small strip in history. */
  overview: string | null;
  /** Every custom instruction used during the call. The score needs to know which offers were allowed. */
  customInstructions: string;
}

/**
 * Call quality score (Section 4, option C).
 * CODE checks compare the transcript with tool results. AI checks need judgement,
 * and only count when their quote is found word for word in the transcript.
 */
export interface QualityCheck {
  id: string;
  label: string;
  weight: number;
  marksLost: number;
  judgedBy: "CODE" | "AI";
  status: "PASS" | "FAIL" | "NOT_APPLICABLE" | "NOT_REVIEWED";
}

export interface QualityFinding {
  checkId: string;
  /** Transcript line number, and the exact words in it that lost the marks. */
  line: number;
  quote: string;
  marksLost: number;
  reason: string;
  /** What Aria should have said or done. */
  expected: string;
  /** KNOWLEDGE_GAP: fix the policies. AGENT_ERROR: fix Aria. */
  cause: "KNOWLEDGE_GAP" | "AGENT_ERROR";
}

export interface QualityReport {
  /** 0 to 100 over the checks that applied. Null when there was nothing to score. */
  score: number | null;
  /** A data leak, an unconfirmed cancellation or an invented policy caps the score. */
  critical: boolean;
  checks: QualityCheck[];
  findings: QualityFinding[];
}
