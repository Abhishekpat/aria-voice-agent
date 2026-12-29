export interface Part {
  text: string;
  marked: boolean;
}

/** Splits a line so the quoted words can be underlined. Quotes may overlap, or be missing from the text. */
export function splitByQuotes(text: string, quotes: string[]): Part[] {
  const marked = new Array<boolean>(text.length).fill(false);
  for (const quote of quotes) {
    const at = quote ? text.indexOf(quote) : -1;
    if (at >= 0) marked.fill(true, at, at + quote.length);
  }
  const parts: Part[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts.at(-1);
    if (last && last.marked === marked[i]) last.text += text[i];
    else parts.push({ text: text[i]!, marked: marked[i]! });
  }
  return parts;
}
