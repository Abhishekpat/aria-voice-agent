import { useRef, useState } from "react";
import type { AppConfig, VoiceOption } from "../../../server/protocol.ts";
import type { LanguageSetting, ReplyLength, Tone, VoiceSettings } from "../../../server/domain/types.ts";
import { speedLabel } from "./format.ts";

export const SPEED = { min: 0.7, max: 1.3, step: 0.05 } as const;
export const TONES: readonly Tone[] = ["Friendly", "Formal", "Empathetic"];
export const LANGUAGES: readonly LanguageSetting[] = ["Auto", "English", "Hindi", "Hinglish"];
export const REPLY_LENGTHS: readonly ReplyLength[] = ["Short", "Detailed"];
export const MAX_INSTRUCTIONS = 600;

const STORAGE_KEY = "aria.voice-settings";

/** Saved settings can be old or edited by hand, so each field is checked and falls back on its own. */
export function readSettings(saved: string | null, config: AppConfig): VoiceSettings {
  const { defaults, voices } = config;
  let raw: Partial<Record<keyof VoiceSettings, unknown>> = {};
  try {
    const parsed: unknown = JSON.parse(saved ?? "{}");
    if (typeof parsed === "object" && parsed !== null) raw = parsed;
  } catch {
    // Not JSON: use the defaults.
  }
  const speedIsValid = typeof raw.speed === "number" && raw.speed >= SPEED.min && raw.speed <= SPEED.max;
  return {
    speed: speedIsValid ? roundSpeed(raw.speed as number) : defaults.speed,
    tone: TONES.find((tone) => tone === raw.tone) ?? defaults.tone,
    voice: voices.find((voice) => voice.id === raw.voice)?.id ?? defaults.voice,
    language: LANGUAGES.find((language) => language === raw.language) ?? defaults.language,
    replyLength: REPLY_LENGTHS.find((length) => length === raw.replyLength) ?? defaults.replyLength,
    customInstructions: typeof raw.customInstructions === "string"
      ? raw.customInstructions.slice(0, MAX_INSTRUCTIONS)
      : defaults.customInstructions,
  };
}

/** Sliders give 1.1500000000000001. Keep two decimals. */
export const roundSpeed = (speed: number) => Math.round(speed * 100) / 100;

function savedText(): string | null {
  try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } // storage can be blocked
}
function save(settings: VoiceSettings): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* still works for this visit */ }
}

export interface SettingsControl {
  settings: VoiceSettings;
  /** `waitMs` holds the save and send until the slider or typing pauses. */
  change: (patch: Partial<VoiceSettings>, waitMs?: number) => void;
}

/** The control panel's values: saved in the browser, and passed to `send` for the live call. */
export function useSettings(config: AppConfig, send: (settings: VoiceSettings) => void): SettingsControl {
  const [settings, setSettings] = useState(() => readSettings(savedText(), config));
  const latest = useRef(settings);
  const timer = useRef<number>(undefined);

  function change(patch: Partial<VoiceSettings>, waitMs = 0) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setSettings(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { save(next); send(next); }, waitMs);
  }
  return { settings, change };
}

export const sameSettings = (a: VoiceSettings, b: VoiceSettings) => describeChange(a, b, []) === "";

/** Names what is different, e.g. "Speed 1.10×, Formal tone". Empty when nothing is. */
export function describeChange(before: VoiceSettings, after: VoiceSettings, voices: VoiceOption[]): string {
  const parts: string[] = [];
  if (before.speed !== after.speed) parts.push(`speed ${speedLabel(after.speed)}`);
  if (before.tone !== after.tone) parts.push(`${after.tone.toLowerCase()} tone`);
  if (before.voice !== after.voice) {
    parts.push(`voice ${voices.find((voice) => voice.id === after.voice)?.name ?? after.voice}`);
  }
  if (before.language !== after.language) {
    parts.push(after.language === "Auto" ? "auto-detect language" : after.language);
  }
  if (before.replyLength !== after.replyLength) parts.push(`${after.replyLength.toLowerCase()} replies`);
  if (before.customInstructions !== after.customInstructions) parts.push("custom instructions");
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
