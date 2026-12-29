// Runs on the browser's audio thread. Turns microphone audio (usually 48 kHz)
// into the format the server expects: 16 kHz, 16-bit, mono, 40 ms per message.
// Plain JavaScript because the browser loads this file directly, outside the bundle.

const OUTPUT_RATE = 16000;
const CHUNK_SAMPLES = 640; // 40 ms at 16 kHz

// 16 kHz audio can only hold sound below 8 kHz. Anything higher would fold back
// as noise, so a low-pass filter removes it before samples are dropped.
const CUTOFF_HZ = 7000;
const TAPS = 63;

function lowPassFilter(inputRate) {
  const middle = (TAPS - 1) / 2;
  const cutoff = CUTOFF_HZ / inputRate;
  const weights = new Float32Array(TAPS);
  let sum = 0;
  for (let i = 0; i < TAPS; i++) {
    const x = i - middle;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const hamming = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (TAPS - 1));
    weights[i] = sinc * hamming;
    sum += weights[i];
  }
  return weights.map((w) => w / sum); // keep the volume unchanged
}

class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.weights = lowPassFilter(sampleRate); // `sampleRate` is a global on this thread
    this.history = new Float32Array(TAPS); // the last TAPS input samples, as a ring
    this.historyAt = 0;
    this.step = sampleRate / OUTPUT_RATE; // input samples per output sample
    this.untilNext = 0; // input samples left before the next output sample
    this.previous = 0;
    this.chunk = new Int16Array(CHUNK_SAMPLES);
    this.filled = 0;
  }

  filter(sample) {
    this.history[this.historyAt] = sample;
    this.historyAt = (this.historyAt + 1) % TAPS;
    let sum = 0;
    for (let i = 0; i < TAPS; i++) sum += this.weights[i] * this.history[(this.historyAt + i) % TAPS];
    return sum;
  }

  push(sample) {
    const limited = Math.max(-1, Math.min(1, sample));
    this.chunk[this.filled++] = Math.round(limited * 32767);
    if (this.filled === CHUNK_SAMPLES) {
      this.port.postMessage(this.chunk.buffer, [this.chunk.buffer]);
      this.chunk = new Int16Array(CHUNK_SAMPLES);
      this.filled = 0;
    }
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const raw of input) {
      const current = this.filter(raw);
      // An output sample can fall between two input samples (44.1 kHz microphones), so blend them.
      while (this.untilNext <= 0) {
        this.push(current + (this.previous - current) * -this.untilNext);
        this.untilNext += this.step;
      }
      this.untilNext -= 1;
      this.previous = current;
    }
    return true;
  }
}

registerProcessor("mic-processor", MicProcessor);
