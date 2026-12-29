// Decides which language Aria answers in. Done in code, per turn, so switching mid-call is
// immediate and does not depend on the model noticing.
import { isNumberWord } from "../domain/spoken.ts";
import type { SpokenLanguage } from "../domain/types.ts";

const DEVANAGARI = /[\u0900-\u097F]/;
// Common Hindi words as they are typed in Roman letters. Words that are also English
// ("to", "me", "is", "the", "do", "par") are left out on purpose.
const ROMAN_HINDI = new Set(`hai hain hoon hu tha thi mera meri mere aap aapka aapki mujhe mujhko humko kya kyu kyun kab kahan kaha kaise kaun
  kitna kitne nahi nahin haan ji karna karni karo kardo kar karke chahiye chahte raha rahi rahe gaya gayi gaye hua hui abhi yeh ye woh wo iska uska
  aur lekin magar bhi toh wala wali batao bataiye bolo dijiye paisa paise wapas nahi mat theek thik accha achha bilkul namaste shukriya dhanyavaad
  aaya aayi milega mila hoga hogi sakta sakti sakte liye se ko ka ki ke mein`.split(/\s+/));
/** Too short to say anything about language: "ok", "1177", "hello", "ORD-103". */
const NEUTRAL = /^(ok|okay|hello|hi|hmm|bye|ord|yes|no|thanks|please|\p{N}+)$/iu;

/** Hindi words written in English letters. The voice mispronounces these, so Aria should not write them. */
export const romanHindiIn = (text: string): string[] =>
  text.split(/[^\p{L}\p{M}]+/u).filter((word) => ROMAN_HINDI.has(word.toLowerCase()));

/** Returns null when the words do not show a language, so the caller keeps the previous one. */
export function detectLanguage(text: string): SpokenLanguage | null {
  const words = text.normalize("NFC").split(/[^\p{L}\p{M}\p{N}]+/u)
    // Order IDs and phone digits are read out in either language, whatever the rest of the call is in.
    .filter((w) => w && !NEUTRAL.test(w) && !(isNumberWord(w) && w.toLowerCase() !== "do"));
  if (words.length === 0) return null;

  const hindi = words.filter((w) => DEVANAGARI.test(w)).length;
  const romanHindi = words.filter((w) => ROMAN_HINDI.has(w.toLowerCase())).length;
  const english = words.length - hindi - romanHindi;

  if (hindi > 0) return english + romanHindi > 0 ? "Hinglish" : "Hindi";
  // One Roman Hindi word in a long English sentence is usually a mishearing.
  if (romanHindi > 0 && romanHindi / words.length >= 0.2) return "Hinglish";
  return "English";
}
