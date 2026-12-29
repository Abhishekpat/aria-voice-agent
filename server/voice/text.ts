// Small text helpers between the language model and the voice.

/** The customer is wrapping up. Together with Aria's own goodbye, this ends the call. */
export const isClosing = (text: string): boolean =>
  /\b(good ?bye|bye|that'?s (all|it)|that is all|nothing else|thanks|thank you|shukriya|dhanyavaad|bas (itna|itni|yahi|ho gaya))\b|धन्यवाद|शुक्रिया|थैंक|बाय|अलविदा|बस (इतना|यही|हो गया)/i.test(text);

/** Closing questions the model adds to nearly every reply. They cost time and sound like a script. */
export const isFiller = (sentence: string): boolean =>
  /^(so,? )?(is there )?(anything|something) else\b.*\?$|^(और|aur) (कुछ|कोई)( और)? .*\?$|^क्या (आपको |मैं )?(कुछ और|और कुछ|और कोई) .*\?$/i.test(sentence.trim());

/** Aria's last words end the call. Judged from what she says, because a hidden marker was often forgotten. */
export function saysGoodbye(text: string): boolean {
  if (/[?？]\s*$/.test(text)) return false;
  return /\b(good ?bye|bye)\b|बाय|अलविदा|नमस्ते[!।.\s]*$|नमस्कार[!।.\s]*$/i.test(text);
}

/** Cuts streamed text into pieces the voice can start on early, without breaking a sentence badly. */
export class SentenceSplitter {
  private buffer = "";
  private first = true;

  push(delta: string): string[] {
    this.buffer += delta;
    const pieces: string[] = [];
    for (;;) {
      const cut = this.findCut();
      if (cut < 0) return pieces;
      const piece = this.buffer.slice(0, cut).trim();
      this.buffer = this.buffer.slice(cut);
      if (piece) {
        pieces.push(piece);
        this.first = false;
      }
    }
  }

  flush(): string[] {
    const rest = this.buffer.trim();
    this.buffer = "";
    return rest ? [rest] : [];
  }

  private findCut(): number {
    // A full stop counts only when followed by a space, so "₹1.5" and "ORD-103." mid-stream are safe.
    const end = this.buffer.search(/[.!?।](?=\s)/);
    if (end >= 0) return end + 1;
    // For the first piece only, a comma is good enough: it gets Aria talking sooner.
    if (this.first) {
      const comma = this.buffer.slice(24).search(/[,;:](?=\s)/);
      if (comma >= 0) return 24 + comma + 1;
    }
    return -1;
  }
}

/** Removes what should never be spoken: markdown and emoji. */
export function cleanForSpeech(text: string): string {
  return text.replace(/[*_#`~]/g, "").replace(/\p{Extended_Pictographic}/gu, "").replace(/\s+/g, " ").trim();
}

/** Spells out codes: "ORD-103" -> "O R D 1 0 3". The transcript keeps the original. */
export function pronounce(text: string): string {
  return text.replace(/\b(ORD|BD|DL)-(\d+)\b/g, (_, letters: string, digits: string) =>
    `${[...letters].join(" ")} ${[...digits].join(" ")}`);
}

/** The part of `text` that had been heard when Aria was cut off, ending on a whole word. */
export function heardPart(text: string, playedMs: number, totalMs: number): string {
  if (totalMs <= 0 || playedMs >= totalMs) return text;
  const cut = Math.floor(text.length * (playedMs / totalMs));
  const lastSpace = text.lastIndexOf(" ", cut);
  return lastSpace > 0 ? text.slice(0, lastSpace) : "";
}

// "Hmm", "okay" and "haan" while Aria talks mean "go on", not "stop".
const LISTENING_SOUNDS = new Set(`hm hmm mm mmm mhm uh um ah oh ok okay yeah yes right sure haan han ha ji accha achha acha theek thik hai
  हम्म हाँ हां हा जी अच्छा ओके ठीक है`.split(/\s+/).map((w) => w.normalize("NFC")));

/** One of these is enough to stop Aria. Any other single word may still be a mishearing. */
const STOP_WORDS = /^(wait|stop|excuse|listen|no|hello|ruk|ruko|ruke|rukiye|suno|suniye|nahi|nahin|रुक|रुको|रुके|रुकिए|रुकिये|सुनो|सुनिए|सुनिये|नहीं|हेलो|हैलो|वेट|स्टॉप)$/;

/** Is this the customer taking over, or only a sound of agreement? */
export function wantsToSpeak(partial: string): boolean {
  const words = wordsOf(partial);
  if (isListeningSound(partial)) return false;
  return words.length >= 2 || STOP_WORDS.test(words[0] ?? "");
}

export const wordsOf = (text: string): string[] =>
  text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

export const isListeningSound = (text: string): boolean => {
  const words = wordsOf(text);
  return words.length <= 3 && words.every((word) => LISTENING_SOUNDS.has(word));
};

/** Three or more words in a row that Aria is saying right now: her own voice came back through the microphone. */
export function isEcho(heard: string, speaking: string): boolean {
  const words = wordsOf(heard);
  return words.length >= 3 && ` ${wordsOf(speaking).join(" ")} `.includes(` ${words.join(" ")} `);
}
