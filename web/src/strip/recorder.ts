// Saves the voice strip while the call runs, so the record page can draw it again.
import { BANDS, BandReader } from "./bands.ts";

export const BYTES_PER_COLUMN = BANDS * 2; // customer bands, then Aria bands
export const COLUMN_MS = 100;
export const OVERVIEW_COLUMNS = 120;

export class StripRecorder {
  private readonly customer: BandReader;
  private readonly aria: BandReader;
  private readonly startedAt = performance.now();
  private readonly levels = new Float32Array(BANDS);
  private readonly columns: Uint8Array[] = [];
  private readonly timer: number;

  constructor(customer: AnalyserNode, aria: AnalyserNode) {
    this.customer = new BandReader(customer);
    this.aria = new BandReader(aria);
    // A timer, not animation frames: those stop when the tab is hidden.
    this.timer = window.setInterval(() => this.sample(), COLUMN_MS / 2);
  }

  private sample(): void {
    const now = Math.floor((performance.now() - this.startedAt) / COLUMN_MS);
    // Browsers slow timers in hidden tabs, so fill every column we may have missed.
    const first = Math.min(this.columns.length, now);
    while (this.columns.length <= now) this.columns.push(new Uint8Array(BYTES_PER_COLUMN));
    this.customer.read(this.levels);
    this.keepPeaks(first, now, 0);
    this.aria.read(this.levels);
    this.keepPeaks(first, now, BANDS);
  }

  private keepPeaks(first: number, last: number, offset: number): void {
    for (const column of this.columns.slice(first, last + 1)) {
      for (let band = 0; band < BANDS; band++) {
        column[offset + band] = Math.max(column[offset + band]!, Math.round(this.levels[band]! * 255));
      }
    }
  }

  stop(): void {
    window.clearInterval(this.timer);
  }

  /** The payload the server stores, both parts in base64. */
  result(): { strip: string; overview: string } {
    const strip = new Uint8Array(this.columns.length * BYTES_PER_COLUMN);
    this.columns.forEach((column, i) => strip.set(column, i * BYTES_PER_COLUMN));
    return { strip: toBase64(strip), overview: toBase64(summarise(strip)) };
  }
}

/** Shrinks a call of any length to 120 columns of 2 bytes: customer loudness, Aria loudness. */
export function summarise(strip: Uint8Array): Uint8Array {
  const length = strip.length / BYTES_PER_COLUMN;
  const overview = new Uint8Array(OVERVIEW_COLUMNS * 2);
  for (let column = 0; column < length; column++) {
    const slot = Math.floor((column * OVERVIEW_COLUMNS) / length);
    for (const lane of [0, 1]) {
      const start = column * BYTES_PER_COLUMN + lane * BANDS;
      const loudness = strip.subarray(start, start + BANDS).reduce((sum, level) => sum + level, 0) / BANDS;
      overview[slot * 2 + lane] = Math.max(overview[slot * 2 + lane]!, loudness);
    }
  }
  return overview;
}

/**
 * The levels at any point in a saved strip. Between two columns it blends them,
 * so a short call stretched across a wide screen stays smooth instead of blocky.
 */
export function levelAt(bytes: Uint8Array, bytesPerColumn: number, column: number, index: number): number {
  const before = Math.floor(column);
  const left = bytes[before * bytesPerColumn + index] ?? 0;
  const right = bytes[(before + 1) * bytesPerColumn + index] ?? left;
  return (left + (right - left) * (column - before)) / 255;
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
}
