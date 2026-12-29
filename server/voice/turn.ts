// Has the customer finished, or only paused? People stop for a moment before and between digits.
// Speech recognition hears that silence as the end of a turn, so the words are checked as well.
import { clarifyNumbers, digitsAtEnd } from "../domain/spoken.ts";

/** How long to wait when they are clearly in the middle of something. */
const UNFINISHED_MS = 1500;

const DOTS = /[\s.,;:!?।…-]+$/u;
/** "my order number is", "last four digits हैं", "order ID" with nothing after it. */
const ANNOUNCES_NUMBER = /(?:number|digits?|\bid|\bord|last (?:four|4)|नंबर|नम्बर|अंक|आईडी|डिजिट्स?)(?:\s+(?:is|are|hai|hain|है|हैं|to|तो))?$/iu;
/** "I don't have my order number" and "what is my order number" are finished, although they end the same way. */
const ABOUT_THE_NUMBER = /\b(?:what|which|need|want|not|don'?t|didn'?t|can'?t|forgot|forget|lost|without|kya|nahi|nahin|bhool|pata)\b|क्या|नहीं|नही|भूल|चाहिए/iu;
const ENDS_ON_JOINING_WORD = /(?:^|\s)(?:and|or|but|because|if|my|the|a|an|um+|uh+|aur|lekin|kyunki|mera|meri|mere|और|लेकिन|क्योंकि|मेरा|मेरी|मेरे|कि)$/iu;
/** The words right before a phone number's last digits. The dotted letters in फ़ोन and आख़िरी may be typed without the dot. */
const PHONE_COMES_NEXT = /(?:\blast|\bdigits?|\bphone|\bmobile|\bends?|\bending|\ba?akh?ri|लास्ट|अंक|डिजिट्स?|फ\u093C?ोन|आख\u093C?िरी)(?:\s+(?:four|4|char|chaar|चार|number|digits?|नंबर|अंक|डिजिट्स?|is|are|in|with|hai|hain|है|हैं))*$/iu;

interface Ending { said: string; digits: string; spokenWords: number; isPhone: boolean }

function ending(text: string): Ending {
  const said = clarifyNumbers(text.normalize("NFC")).replace(DOTS, "");
  const { digits, words, before } = digitsAtEnd(said);
  return { said, digits, spokenWords: words, isPhone: PHONE_COMES_NEXT.test(before.replace(DOTS, "")) };
}

/** Order IDs have three digits and phone digits come in fours, so any other count is only part of a number. */
function stopsInsideNumber({ said, digits, spokenWords, isPhone }: Ending): boolean {
  if (isPhone) return digits.length > 0 && digits.length < 4;
  // One number word alone is usually not a number: "this one", "cancel kar do".
  const isNumber = spokenWords > 1 || /\d$/.test(said);
  return isNumber && [1, 2, 5, 6].includes(digits.length);
}

/** Extra time to wait before thinking about an answer. Zero for a finished sentence, so normal replies stay fast. */
export function patienceMs(text: string): number {
  const end = ending(text);
  const sentence = end.said.split(/[.?!।]\s+/u).at(-1)!;
  const announced = ANNOUNCES_NUMBER.test(sentence) && !ABOUT_THE_NUMBER.test(sentence);
  return announced || ENDS_ON_JOINING_WORD.test(end.said) || stopsInsideNumber(end) ? UNFINISHED_MS : 0;
}

/** True after an order ID. Most people read out their phone digits next, often after a breath. */
export function phoneDigitsMayFollow(text: string): boolean {
  const { said, digits, isPhone } = ending(text);
  return /ORD-\d{3}$/i.test(said) || (digits.length === 3 && !isPhone);
}

/** Joins two parts of one turn. "are 11." + "77." becomes "are 11 77.", so the digits can be read together. */
export const joinParts = (before: string, after: string): string => `${before.replace(DOTS, "")} ${after}`;
