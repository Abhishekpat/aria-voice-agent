// Plays Aria's voice. Audio arrives in small pieces that must join without gaps,
// and must stop at once when the customer talks over her.
import { createSpeechAnalyser } from "./microphone.ts";

const FADE_SECONDS = 0.015; // cutting a wave dead makes a click
const DUCKED_VOLUME = 0.15;
const LEAD_SECONDS = 0.04; // head start for the first piece, so the second arrives in time

interface Reply {
  /** Where each piece sits on the audio clock, in seconds. */
  pieces: { start: number; duration: number }[];
  sources: Set<AudioBufferSourceNode>;
  /** The server has sent everything. */
  complete: boolean;
  startTimer: number | undefined;
}

interface Handlers {
  onStarted: (replyId: number) => void;
  onEnded: (replyId: number, playedMs: number) => void;
}

export class Speaker {
  readonly analyser: AnalyserNode;
  private readonly context: AudioContext;
  private readonly gain: GainNode;
  /** Separate from `gain`, so lowering her voice and cutting it off cannot disturb each other. */
  private readonly volume: GainNode;
  private readonly handlers: Handlers;
  private readonly replies = new Map<number, Reply>();
  /** Finished or interrupted. Audio for these that is still on its way is thrown out. */
  private readonly done = new Set<number>();
  /** Where the next piece starts, counted in samples. Whole numbers, so pieces meet exactly. */
  private nextSample = 0;

  constructor(sampleRate: number, handlers: Handlers) {
    this.handlers = handlers;
    // Running at Aria's own sample rate means pieces join exactly. Otherwise the browser
    // would convert each piece on its own and leave a faint tick at every join.
    this.context = new AudioContext({ sampleRate, latencyHint: "interactive" });
    this.gain = this.context.createGain();
    this.analyser = createSpeechAnalyser(this.context);
    this.volume = this.context.createGain();
    this.gain.connect(this.volume);
    this.volume.connect(this.analyser);
    this.analyser.connect(this.context.destination);
    void this.context.resume();
  }

  /** One binary message: 4 bytes reply id, then 16-bit samples. */
  play(message: ArrayBuffer): void {
    if (message.byteLength < 6) return;
    const replyId = new DataView(message).getUint32(0, true);
    if (this.done.has(replyId)) return;
    const pcm = new Int16Array(message, 4, Math.floor((message.byteLength - 4) / 2));

    const buffer = this.context.createBuffer(1, pcm.length, this.context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i]! / 32768;

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gain);
    const soonest = Math.ceil((this.context.currentTime + LEAD_SECONDS) * this.context.sampleRate);
    const firstSample = Math.max(this.nextSample, soonest);
    const start = firstSample / this.context.sampleRate;
    source.start(start);
    this.nextSample = firstSample + pcm.length;

    const reply = this.replyFor(replyId);
    if (reply.pieces.length === 0) {
      const audibleIn = start - this.context.currentTime + this.outputLatency();
      reply.startTimer = window.setTimeout(() => this.handlers.onStarted(replyId), audibleIn * 1000);
    }
    reply.pieces.push({ start, duration: buffer.duration });
    reply.sources.add(source);
    source.onended = () => {
      reply.sources.delete(source);
      this.finishIfPlayed(replyId);
    };
  }

  /** The server has sent the whole reply. It may still be playing. */
  complete(replyId: number): void {
    if (this.done.has(replyId)) return;
    this.replyFor(replyId).complete = true;
    this.finishIfPlayed(replyId);
  }

  /** Quick to go quiet, gentler coming back. */
  duck(on: boolean): void {
    this.volume.gain.setTargetAtTime(on ? DUCKED_VOLUME : 1, this.context.currentTime, on ? 0.03 : 0.12);
  }

  /** Aria gives one reply at a time, so a new one replaces anything still playing. */
  startReply(replyId: number): void {
    this.duck(false);
    for (const earlier of [...this.replies.keys()]) if (earlier !== replyId) this.interrupt(earlier);
  }

  interrupt(replyId: number): void {
    if (this.done.has(replyId)) return; // it ended just before the interrupt arrived
    const reply = this.replyFor(replyId);
    const heardUntil = this.context.currentTime - this.outputLatency();
    const playedSeconds = reply.pieces.reduce(
      (total, piece) => total + Math.min(Math.max(heardUntil - piece.start, 0), piece.duration), 0);

    const now = this.context.currentTime;
    this.gain.gain.setValueAtTime(1, now);
    this.gain.gain.linearRampToValueAtTime(0, now + FADE_SECONDS);
    this.gain.gain.setValueAtTime(1, now + FADE_SECONDS); // ready for the next reply
    for (const source of reply.sources) {
      source.onended = null;
      source.stop(now + FADE_SECONDS);
    }
    this.nextSample = Math.ceil((now + FADE_SECONDS) * this.context.sampleRate);
    this.finish(replyId, playedSeconds);
  }

  close(): void {
    for (const reply of this.replies.values()) window.clearTimeout(reply.startTimer);
    this.replies.clear();
    if (this.context.state !== "closed") void this.context.close();
  }

  private replyFor(replyId: number): Reply {
    let reply = this.replies.get(replyId);
    if (!reply) {
      reply = { pieces: [], sources: new Set(), complete: false, startTimer: undefined };
      this.replies.set(replyId, reply);
    }
    return reply;
  }

  private finishIfPlayed(replyId: number): void {
    const reply = this.replies.get(replyId);
    if (!reply?.complete || reply.sources.size > 0) return;
    const played = reply.pieces.reduce((total, piece) => total + piece.duration, 0);
    this.done.add(replyId); // no more audio is expected
    // The last samples are still travelling to the speaker.
    window.setTimeout(() => {
      if (this.replies.has(replyId)) this.finish(replyId, played);
    }, this.outputLatency() * 1000);
  }

  private finish(replyId: number, playedSeconds: number): void {
    window.clearTimeout(this.replies.get(replyId)?.startTimer);
    this.replies.delete(replyId);
    this.done.add(replyId);
    this.handlers.onEnded(replyId, Math.round(playedSeconds * 1000));
  }

  /** Time from the browser handing over a sample to it leaving the speaker. Bluetooth can add 200 ms. */
  private outputLatency(): number {
    return this.context.outputLatency || 0;
  }
}
