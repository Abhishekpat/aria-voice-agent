// Small text helpers between the language model and the voice.

/** The model writes this when the conversation is over. It is never spoken. */
export const END_MARK = "[END]";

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

/** Removes what should never be spoken: markdown, emoji and the end mark. */
export function cleanForSpeech(text: string): string {
  return text.replaceAll(END_MARK, "").replace(/[*_#`~]/g, "").replace(/\p{Extended_Pictographic}/gu, "").replace(/\s+/g, " ").trim();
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
