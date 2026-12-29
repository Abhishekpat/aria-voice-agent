import { AMBIGUOUS_NUMBERS, HINDI_TWO_DIGIT } from "./hindi-numbers.ts";

// Turning what people SAY into what the database needs.
// The model usually passes clean values; this is the safety net for when it does not.

// Hindi letters with a dot below (ज़, फ़) can be encoded two ways. Compare them in one form.
const nfc = (text: string): string => text.normalize("NFC");
const nfcKeys = <T>(table: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(table).map(([key, value]) => [nfc(key), value]));

const UNITS: Record<string, string> = nfcKeys({
  zero: "0", oh: "0", o: "0", one: "1", two: "2", three: "3", four: "4",
  five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  shunya: "0", ek: "1", do: "2", teen: "3", char: "4", chaar: "4", paanch: "5",
  panch: "5", chhe: "6", che: "6", chhah: "6", saat: "7", sat: "7", aath: "8", nau: "9",
  "शून्य": "0", "ज़ीरो": "0", "जीरो": "0", "एक": "1", "दो": "2", "तीन": "3", "चार": "4",
  "पांच": "5", "पाँच": "5", "छह": "6", "छः": "6", "छे": "6", "सात": "7", "आठ": "8", "नौ": "9",
  "वन": "1", "टू": "2", "थ्री": "3", "फोर": "4", "फ़ोर": "4", "फाइव": "5", "सिक्स": "6",
  "सेवन": "7", "एट": "8", "नाइन": "9",
});
const TEENS: Record<string, string> = {
  ten: "10", eleven: "11", twelve: "12", thirteen: "13", fourteen: "14", fifteen: "15",
  sixteen: "16", seventeen: "17", eighteen: "18", nineteen: "19",
};
const TENS: Record<string, string> = {
  twenty: "2", thirty: "3", forty: "4", fourty: "4", fifty: "5",
  sixty: "6", seventy: "7", eighty: "8", ninety: "9",
};
const REPEAT: Record<string, number> = { double: 2, triple: 3, "डबल": 2, "ट्रिपल": 3 };
const HUNDRED = new Set(["hundred", "sau", "सौ"]);

const DEVANAGARI_ZERO = 0x0966;

export function toAsciiDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - DEVANAGARI_ZERO));
}

/** "double one double seven" -> "1177", "ek sau teen" -> "103", "1 1 7 7" -> "1177" */
export function spokenDigits(input: string): string {
  const words = toAsciiDigits(nfc(input))
    .toLowerCase()
    .replace(/[-–—_,.#:/]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  let out = "";
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const next = words[i + 1];

    if (AMBIGUOUS_NUMBERS.has(word)) return "";
    if (/^\d+$/.test(word)) {
      out += word;
      continue;
    }
    const repeat = REPEAT[word];
    if (repeat !== undefined && next !== undefined) {
      const digit = UNITS[next] ?? (/^\d$/.test(next) ? next : undefined);
      if (digit !== undefined) {
        out += digit.repeat(repeat);
        i++;
        continue;
      }
    }
    if (HUNDRED.has(word)) {
      // "one hundred [and] three" -> 1 + "03"; "one hundred" -> 1 + "00"
      let j = i + 1;
      if (words[j] === "and") j++;
      const rest = words[j];
      const unit = rest === undefined ? undefined : UNITS[rest];
      const tensAfter = rest === undefined ? undefined : TENS[rest];
      const pair = rest === undefined ? undefined : (TEENS[rest] ?? HINDI_TWO_DIGIT[rest]);
      if (tensAfter !== undefined) {
        // "eight hundred fifty two": the tens word is read by the next turn of this loop.
        i = j - 1;
        continue;
      }
      out += pair ?? (unit === undefined ? "00" : `0${unit}`);
      if (pair !== undefined || unit !== undefined) i = j;
      continue;
    }
    const tens = TENS[word];
    if (tens !== undefined) {
      const unit = next === undefined ? undefined : UNITS[next];
      if (unit !== undefined && unit !== "0") {
        out += tens + unit;
        i++;
      } else {
        out += `${tens}0`;
      }
      continue;
    }
    out += TEENS[word] ?? UNITS[word] ?? HINDI_TWO_DIGIT[word] ?? "";
  }
  return out;
}

export const isNumberWord = (word: string): boolean => {
  const w = nfc(word).toLowerCase();
  return /^[\d०-९]+$/.test(w) || [UNITS, TEENS, TENS, REPEAT, HINDI_TWO_DIGIT].some((table) => Object.hasOwn(table, w)) || HUNDRED.has(w);
};

/** In "last four 1177" the "four" says how many digits follow. It is not one of them. */
const LAST = new Set(["last", "aakhri", "akhri", "aakhiri", "लास्ट", "आखिरी", "आख़िरी"].map(nfc));
const FOUR = new Set(["four", "4", "char", "chaar", "चार", "फोर", "फ़ोर"].map(nfc));
const isCount = (previous: string | undefined, word: string): boolean =>
  previous !== undefined && LAST.has(nfc(previous).toLowerCase()) && FOUR.has(nfc(word).toLowerCase());

/** The number a sentence ends on: "last four digits are double one" -> digits "11", words 2. */
export function digitsAtEnd(text: string): { digits: string; words: number; before: string } {
  const all = text.trim().split(/\s+/);
  let from = all.length;
  while (from > 0 && isNumberWord(all[from - 1]!) && !isCount(all[from - 2], all[from - 1]!)) from--;
  return { digits: spokenDigits(all.slice(from).join(" ")), words: all.length - from, before: all.slice(0, from).join(" ") };
}

/** "order 103" or "ऑर्डर नंबर 103", but not "order 850 rupees". */
const NAMED_ORDER = /(\border|\bord|ऑर्डर|आर्डर|ओआरडी)((?:\s+(?:id|number|no|is|नंबर|आईडी|है))*[\s:,-]+)([1-9]\d{2})(?!\d|,\d)(?!\s*(?:rs|rupee|₹|रुप|टका|ka\b|का))/giu;

/**
 * Rewrites spoken numbers the way the model expects them: "ऑर्डर एक सौ छह, चौबीस अड़सठ" -> "ऑर्डर ORD-106, 2468".
 * Only runs that make three digits or more, so "ek baar" and "kar do" stay words.
 */
export function clarifyNumbers(text: string): string {
  const digits = numbersAsDigits(text);
  return digits.replace(NAMED_ORDER, (_, word: string, between: string, id: string) =>
    /^ord$/i.test(word) ? `ORD-${id}` : `${word}${between}ORD-${id}`);
}

function numbersAsDigits(text: string): string {
  return text.replace(/[\p{L}\p{M}\p{N}]+(?:\s+[\p{L}\p{M}\p{N}]+)*/gu, (phrase) => {
    const out: string[] = [];
    let run: string[] = [];
    const closeRun = () => {
      const loose = run.at(-1) === "and" ? [run.pop()!] : [];
      const digits = run.length > 1 ? spokenDigits(run.join(" ")) : "";
      // Seven digits in one breath are an order ID and then the phone digits.
      const number = digits.length === 7 ? `${digits.slice(0, 3)}, ${digits.slice(3)}` : digits;
      out.push(...(digits.length >= 3 ? [number] : run), ...loose);
      run = [];
    };
    for (const word of phrase.split(/\s+/)) {
      if (run.length === 0 && isCount(out.at(-1), word)) out.push(word);
      else if (isNumberWord(word) || (word === "and" && HUNDRED.has(run.at(-1) ?? ""))) run.push(word);
      else {
        closeRun();
        out.push(word);
      }
    }
    closeRun();
    return out.join(" ");
  });
}

/** Returns "ORD-103", or null when what was heard cannot be an order ID. Never guesses. */
export function normalizeOrderId(input: unknown): string | null {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const cleaned = String(input).replace(/\bo\s*\.?\s*r\s*\.?\s*d\b\.?/gi, " ").replace(/ord(er)?/gi, " ");
  // "COD101" is a misheard "ORD 101". Reading it is safe, because the phone digits must still match.
  const digits = spokenDigits(cleaned.replace(/(\p{L})(?=\d)/gu, "$1 "));
  return /^\d{3}$/.test(digits) ? `ORD-${digits}` : null;
}

/** Returns exactly four digits, or null. */
export function normalizeLast4(input: unknown): string | null {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const digits = spokenDigits(String(input));
  return /^\d{4}$/.test(digits) ? digits : null;
}

const YES = new Set([
  "yes", "yeah", "yep", "yup", "sure", "confirm", "confirmed", "ok", "okay", "correct",
  "haan", "han", "haa", "ha", "haanji", "ji", "bilkul", "theek", "thik", "sahi", "pakka",
  "हाँ", "हां", "हा", "जी", "बिल्कुल", "ठीक", "सही", "पक्का", "यस", "ओके", "कन्फर्म", "कंफर्म",
].map(nfc));
const YES_PHRASES = [
  /\bgo ahead\b/, /\bdo it\b/, /\bcancel it\b/,
  /\b(kar|kr) ?(do|dijiye|dijiyega|dena)\b/, /\bcancel karo\b/, /कर (दो|दीजिए|दीजिये|दें|देना)/, /कैंसिल करो/,
];
// Any of these makes the answer less than a clear yes, so the order is left alone and Aria asks again.
const NOT_CLEAR = new Set([
  "no", "nope", "nah", "not", "dont", "don't", "never", "stop", "wait", "hold", "but", "maybe", "later",
  "actually", "instead", "keep", "if", "unless", "think",
  // "haan, bolo" and "yes, I'm listening" mean "go on", not "cancel it".
  "listening", "hello", "bol", "bolo", "boliye", "bolie", "boliyega", "sun", "suno", "suniye",
  "बोल", "बोलो", "बोलिए", "बोलिये", "सुन", "सुनो", "सुनिए", "सुनिये", "हेलो", "हैलो",
  "what", "when", "how", "why", "which", "where", "who",
  "nahi", "nahin", "nahii", "mat", "na", "ruko", "rukiye", "ruk", "lekin", "par", "magar", "shayad", "rehne", "baad",
  "kya", "kab", "kaise", "kyun", "kyu", "kitna", "kitne", "kaun", "kahan",
  "नहीं", "नही", "मत", "ना", "रुको", "रुकिए", "रुकिये", "लेकिन", "पर", "मगर", "शायद", "रहने", "बाद", "नो", "वेट",
  "क्या", "कब", "कैसे", "क्यों", "कितना", "कितने", "कौन", "कहाँ", "कहां",
].map(nfc));

/** True only for an unambiguous yes in English, Hindi or Hinglish. Doubt counts as no. */
export function isClearYes(utterance: string): boolean {
  const text = nfc(utterance).toLowerCase().replace(/[’]/g, "'").replace(/[.,!?।"]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return false;
  const words = text.split(" ");
  // "haan kar do na" is a friendly yes; a closing "na" is only a negation when it stands alone.
  if (words.length > 1 && (words.at(-1) === "na" || words.at(-1) === "ना")) words.pop();
  if (words.some((w) => NOT_CLEAR.has(w))) return false;
  return words.some((w) => YES.has(w)) || YES_PHRASES.some((p) => p.test(text));
}
