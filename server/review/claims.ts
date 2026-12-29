// Finds checkable claims in one line of Aria's speech. Each claim keeps the exact words,
// because a lost mark must quote them.
import { toAsciiDigits } from "../domain/spoken.ts";

export interface Claim {
  quote: string;
  value: number;
}

const toNumber = (digits: string): number => Number(toAsciiDigits(digits).replace(/,/g, ""));
const NUMBER = "[0-9०-९][0-9०-९,]*";

function find(text: string, pattern: RegExp): Claim[] {
  return [...text.matchAll(pattern)].map((m) => ({
    quote: m[0].trim(),
    value: toNumber(m.slice(1).find((group) => group !== undefined) ?? ""),
  }));
}

/** "₹1,250", "1250 rupees", "850 रुपये" */
export const moneyIn = (text: string): Claim[] =>
  find(text, new RegExp(`₹\\s?(${NUMBER})|(${NUMBER})\\s?(?:rupees|rupee|rupaye|rupay|rs\\b|रुपये|रुपए|रुपया)`, "giu"));

/** "10% off", "10 percent" */
export const percentIn = (text: string): Claim[] =>
  find(text, new RegExp(`(${NUMBER})\\s?(?:%|percent|per cent|प्रतिशत|परसेंट)`, "giu"));

const NEGATION = /\b(not|cannot|can't|can’t|couldn't|won't|isn't|nahi|nahin|unable)\b|नहीं|नही/i;
// Asking or explaining is not claiming: "should I…", "once it is cancelled", "if…".
const NOT_A_CLAIM = /\?|\b(if|once|only|before|whether|agar)\b|अगर/i;

function claimIn(text: string, pattern: RegExp): string | null {
  for (const sentence of text.split(/(?<=[.!?।])\s+/)) {
    const match = sentence.match(pattern);
    if (match && !NEGATION.test(sentence) && !NOT_A_CLAIM.test(sentence)) return match[0].trim();
  }
  return null;
}

/** Aria says a cancellation has happened. Returns her words, or null. */
export const saysCancelled = (text: string): string | null =>
  claimIn(text, /\b(?:is|been|i have|i've|now|successfully)\s+(?:now\s+|successfully\s+)?cancell?ed\b|cancel (?:kar diya|kar di|ho gaya|ho gayi|ho chuka)|(?:कैंसिल|कैंसल|रद्द) (?:कर दिया|कर दी|हो गया|हो गई|हो चुका)/i);

/** Aria says she is connecting the customer to a person. Returns her words, or null. */
export const saysConnecting = (text: string): string | null =>
  claimIn(text, /\b(?:i am|i'm|i'll|i will|let me)\s+(?:now\s+)?(?:connect|connecting|transfer|transferring)\b[^.!?।]*|(?:connect|transfer) kar (?:rahi|raha|deti|dungi)\b|(?:कनेक्ट|ट्रांसफर|ट्रांसफ़र) कर (?:रही|रहा|देती|दूंगी|दूँगी)|जोड़ रही/i);
