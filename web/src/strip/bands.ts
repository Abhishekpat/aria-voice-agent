// Turns live sound into 14 numbers between 0 and 1: how strong each pitch range is.
// Speech is mostly between 110 and 6500 Hz, and we hear pitch in ratios, so each band is
// the same ratio wide rather than the same number of Hz.

export const BANDS = 14;
const LOWEST_HZ = 110;
const HIGHEST_HZ = 6500;

/** Loudness in dB that counts as silence and as full ink. High bands get a lift, as speech is weaker there. */
const SILENCE_DB = -72;
const RANGE_DB = 46;
const LIFT_PER_BAND_DB = 2;

export class BandReader {
  private readonly analyser: AnalyserNode;
  private readonly spectrum: Float32Array<ArrayBuffer>;
  private readonly edges: number[] = [];

  constructor(analyser: AnalyserNode) {
    this.analyser = analyser;
    this.spectrum = new Float32Array(analyser.frequencyBinCount);
    const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
    for (let i = 0; i <= BANDS; i++) {
      const hz = LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** (i / BANDS);
      this.edges.push(Math.round(hz / hzPerBin));
    }
  }

  /** Writes the current levels into `levels`, low pitch first. */
  read(levels: Float32Array): void {
    this.analyser.getFloatFrequencyData(this.spectrum);
    for (let band = 0; band < BANDS; band++) {
      const from = this.edges[band]!;
      const to = Math.max(from + 1, this.edges[band + 1]!); // low bands can be narrower than one bin
      let loudest = -Infinity;
      for (let bin = from; bin < to; bin++) loudest = Math.max(loudest, this.spectrum[bin] ?? -Infinity);
      const level = (loudest - SILENCE_DB + band * LIFT_PER_BAND_DB) / RANGE_DB;
      levels[band] = Math.min(1, Math.max(0, level));
    }
  }
}
