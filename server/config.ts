// Everything that comes from the environment, in one place.
import type { VoiceOption } from "./protocol.ts";
import type { VoiceSettings } from "./domain/types.ts";

try {
  process.loadEnvFile();
} catch {
  // No .env file. Hosted servers set real environment variables instead.
}

const env = (name: string): string => process.env[name]?.trim() ?? "";

export const config = {
  port: Number(env("PORT")) || 8080,
  databaseUrl: env("DATABASE_URL") || undefined,
  sarvamKey: env("SARVAM_API_KEY"),
  deepgramKey: env("DEEPGRAM_API_KEY"),
  geminiKey: env("GEMINI_API_KEY"),
  sttFirst: env("STT_PROVIDER") === "sarvam" ? ("sarvam" as const) : ("deepgram" as const),
  /** Silence after which the customer's turn is over. Shorter answers sooner but cuts in more often. */
  endOfTurnMs: Number(env("END_OF_TURN_MS")) || 300,
  /** Protects the free credits behind a public link. */
  /** Vercel closes every connection after 5 minutes. Stopping at 4 leaves time to say goodbye and save. */
  maxCallMinutes: env("VERCEL") ? 4 : 8,
  maxLiveCalls: 4,
};

/** Sarvam is the only key a call cannot work without: it is Aria's voice. */
export function missingKeys(): string[] {
  return config.sarvamKey ? [] : ["SARVAM_API_KEY"];
}

export const VOICES: readonly VoiceOption[] = [
  { id: "simran_enhi_customer", name: "Simran", description: "Warm, conversational" },
  { id: "ishita_enhi_customer", name: "Ishita", description: "Bright, quick" },
  { id: "shalini_enhi_customer", name: "Shalini", description: "Calm, measured" },
];

export const DEFAULT_SETTINGS: VoiceSettings = {
  speed: 1, tone: "Friendly", voice: VOICES[0]!.id, language: "Auto", replyLength: "Short", customInstructions: "",
};

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.find((option) => option === value) ?? fallback;

/** Settings arrive from a browser, so nothing in them is trusted. */
export function cleanSettings(input: unknown): VoiceSettings {
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const speed = Number(raw.speed);
  return {
    speed: Number.isFinite(speed) ? Math.round(Math.min(1.3, Math.max(0.7, speed)) * 100) / 100 : 1,
    tone: oneOf(raw.tone, ["Friendly", "Formal", "Empathetic"], DEFAULT_SETTINGS.tone),
    voice: oneOf(raw.voice, VOICES.map((v) => v.id), DEFAULT_SETTINGS.voice),
    language: oneOf(raw.language, ["Auto", "English", "Hindi", "Hinglish"], DEFAULT_SETTINGS.language),
    replyLength: oneOf(raw.replyLength, ["Short", "Detailed"], DEFAULT_SETTINGS.replyLength),
    customInstructions: typeof raw.customInstructions === "string" ? raw.customInstructions.slice(0, 600) : "",
  };
}
