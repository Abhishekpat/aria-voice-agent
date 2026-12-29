import { BANDS, BandReader } from "../strip/bands.ts";

/** The two sounds of a call, for anything that listens to them. */
export interface Voices {
  customer: AnalyserNode;
  aria: AnalyserNode;
}

/** How loud a voice is right now, from 0 to 1. */
export class Loudness {
  private readonly reader: BandReader;
  private readonly levels = new Float32Array(BANDS);

  constructor(analyser: AnalyserNode) {
    this.reader = new BandReader(analyser);
  }

  now(): number {
    this.reader.read(this.levels);
    return this.levels.reduce((sum, level) => sum + level, 0) / BANDS;
  }
}
