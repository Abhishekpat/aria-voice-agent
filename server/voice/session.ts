// One phone call. Decides whose turn it is, and connects hearing, thinking, tools and speaking.
//
//   customer speaks -> onPartial / onFinal -> startReply -> think (model + tools) -> say -> browser plays
//
// A reply only becomes part of the transcript once the customer can hear it.
import { cleanSettings, config } from "../config.ts";
import type { CallBody } from "../db.ts";
import { clarifyNumbers } from "../domain/spoken.ts";
import { newCallState, runTool, type CallState, type OrderStore } from "../domain/tools.ts";
import type { Order, SpokenLanguage, TranscriptLine, VoiceSettings } from "../domain/types.ts";
import type { CallStatus, ClientMessage, EndReason, ErrorCode, ServerMessage } from "../protocol.ts";
import { detectLanguage } from "./language.ts";
import type { ChatEvent, ChatMessage, streamChat, ToolCall } from "./llm.ts";
import { buildPrompt, FIXED_LINES, replyReminder, TOOL_SPECS } from "./prompt.ts";
import type { openStt, SttStream } from "./stt.ts";
import { cleanForSpeech, heardPart, isClosing, isEcho, isFiller, isListeningSound, pronounce, saysGoodbye, SentenceSplitter, wantsToSpeak } from "./text.ts";
import { joinParts, patienceMs, phoneDigitsMayFollow } from "./turn.ts";
import { TTS_SAMPLE_RATE, type ReplyEvents, type SpokenReply, type VoiceStyle } from "./tts.ts";

export interface CallStore extends OrderStore {
  listOrders(): Promise<Order[]>;
  saveCall(id: string, connection: number, body: CallBody, resume: ResumeData | null): Promise<boolean>;
}
/** What another connection, perhaps on another server, needs to go on with this call. */
export interface ResumeData {
  startedAt: number;
  settings: VoiceSettings;
  language: SpokenLanguage;
  languagesHeard: SpokenLanguage[];
  instructions: string[];
  memory: ChatMessage[];
  /** A waiting "shall I cancel?" is left out on purpose: after a dropped line she has to ask again. */
  rules: Pick<CallState, "customerTurn" | "line" | "lastCustomerText" | "verifiedCustomer" | "activeOrderId" | "failedVerifications">;
  verifiedOrderIds: string[];
}
export interface DroppedCall {
  /** 1 for the first connection of a call, 2 for the one after it dropped, and so on. */
  connection: number;
  body: CallBody;
  resume: ResumeData;
}
export interface CallDeps {
  store: CallStore;
  chat: typeof streamChat;
  openStt: typeof openStt;
  voice: { prepare(): void; close(): void; speak(style: VoiceStyle, events: ReplyEvents): Pick<SpokenReply, "say" | "finish" | "cancel"> };
  send(message: ServerMessage): void;
  sendAudio(frame: Buffer): void;
  /** Called once, after everything about the call is saved. Not called if the call went on over another connection. */
  onEnded(id: string): void;
  /** Shortened in tests. */
  silenceMs?: number;
}

const SILENCE_MS = 8000;
const MAX_TOOL_ROUNDS = 4;
/** Replies are numbered from here on each new connection, so sound from the old one is never mixed in. */
const REPLIES_PER_CONNECTION = 10_000;
/** Speech recognition may drop this many times in one call before Aria gives up. */
const MAX_EAR_LOSSES = 3;
/** If the customer starts again but no words follow, answer what there is after this long. */
const RESUMED_MS = 4000;
/** Once a sound is over, its last words arrive within about 100 ms. After this long there are none. */
const WORDS_FOLLOW_MS = 400;
/** After an order ID, a finished reply is kept back until this long after the customer's turn. */
const DIGITS_MAY_FOLLOW_MS = 700;
/** How long to stay quiet while waiting to learn whether a sound was speech. */
const DUCK_MS = 1800;
/** Speech recognition always closes a turn within this time of the last sound. */
const LONGEST_TURN_END_MS = 4000;
/** A held "haan" counts as an answer when Aria's reply ended with a question. */
const ENDS_WITH_QUESTION = /\?\s*$/;

interface Reply {
  id: number;
  abort: AbortController;
  settings: VoiceSettings;
  language: SpokenLanguage;
  speech: Pick<SpokenReply, "say" | "finish" | "cancel">;
  text: string;
  audioMs: number;
  /** Set when the browser reports sound. Until then the customer has heard nothing. */
  audibleAt: number | null;
  /** Sound kept back while it is unclear whether the customer has finished. Null when it goes straight out. */
  held: (() => void)[] | null;
  line: TranscriptLine | null;
  /** The model's own record of this reply, shortened if Aria is interrupted. */
  memory: { role: "assistant"; content: string | null } | null;
  audioComplete: boolean;
  endAfter: EndReason | null;
  /** When each stage was reached, to see where the response time goes. */
  marks: { heard: number; words?: number; audio?: number };
}

/** The record names one language per call: the one the customer used most, not the one they ended in. */
function mostCommon<T>(values: T[]): T | undefined {
  const count = (value: T) => values.filter((v) => v === value).length;
  return values.reduce<T | undefined>((best, value) => (best === undefined || count(value) > count(best) ? value : best), undefined);
}

export class CallSession {
  readonly id: string;
  private readonly deps: CallDeps;
  private readonly dropped: DroppedCall | null;
  private readonly startedAt: number;
  private readonly state: CallState = newCallState();
  private readonly transcript: TranscriptLine[];
  private readonly memory: ChatMessage[];
  private settings: VoiceSettings;
  private language: SpokenLanguage;
  private stt: (SttStream & { provider: string }) | null = null;
  private reply: Reply | null = null;
  private replyCount: number;
  private heldAnswer = "";
  private checkedIn = false;
  private modelFailures = 0;
  private earLosses = 0;
  /** Nothing more is heard or said. The call may still go on over another connection. */
  private ended = false;
  /** The call is over for good. */
  private closed = false;
  private silenceTimer: NodeJS.Timeout | undefined;
  private limitTimer: NodeJS.Timeout | undefined;
  private playbackTimer: NodeJS.Timeout | undefined;
  private duckTimer: NodeJS.Timeout | undefined;
  private holdTimer: NodeJS.Timeout | undefined;
  /** Set while Aria waits because the customer's turn sounds unfinished. */
  private patience: NodeJS.Timeout | null = null;
  /** When the last loud microphone audio arrived. The response-time clock starts here. */
  private lastVoiceAt = Date.now();
  private noiseFloor = 200;
  /** Null when the microphone was too quiet to tell, so no made-up response time is shown. */
  private speechEndedAt: number | null = null;
  private saving: Promise<boolean> = Promise.resolve(true);
  private readonly instructions: Set<string>;
  private readonly languagesHeard: SpokenLanguage[];

  /** `dropped` is a call whose connection was lost. Without it, this is a new call. */
  constructor(id: string, settings: VoiceSettings, deps: CallDeps, dropped: DroppedCall | null = null) {
    const before = dropped?.resume;
    this.id = id;
    this.settings = settings;
    this.deps = deps;
    this.dropped = dropped;
    this.startedAt = before?.startedAt ?? Date.now();
    this.transcript = dropped?.body.transcript ?? [];
    this.memory = before?.memory ?? [];
    this.instructions = new Set(before?.instructions);
    this.languagesHeard = before?.languagesHeard ?? [];
    this.replyCount = ((dropped?.connection ?? 1) - 1) * REPLIES_PER_CONNECTION;
    this.language = settings.language === "Auto" ? before?.language ?? "English" : settings.language;
    if (dropped && before) {
      const { events, handoff } = dropped.body;
      Object.assign(this.state, before.rules, { events, handoff, verifiedOrderIds: new Set(before.verifiedOrderIds) });
    }
    this.rememberInstructions();
  }

  get isOver(): boolean {
    return this.closed;
  }

  private rememberInstructions(): void {
    if (this.settings.customInstructions.trim()) this.instructions.add(this.settings.customInstructions.trim());
  }

  /** `key` is what the browser must show to go on with this call after a dropped connection. */
  async start(key: string): Promise<void> {
    this.deps.voice.prepare();
    await this.connectStt();
    if (this.ended) return;
    if (this.dropped) {
      this.deps.send({ type: "resumed", lines: this.transcript, events: this.state.events, handoff: this.state.handoff, settings: this.settings });
    } else {
      this.deps.send({ type: "ready", callId: this.id, key, startedAt: new Date(this.startedAt).toISOString(), sampleRate: TTS_SAMPLE_RATE });
    }
    this.deps.send({ type: "orders", orders: await this.deps.store.listOrders() });
    this.limitTimer = setTimeout(() => {
      if (this.patience) clearTimeout(this.patience);
      this.patience = null;
      this.stopReply();
      this.sayFixed(FIXED_LINES.timeLimit[this.language], "TIME_LIMIT");
    }, Math.max(0, config.maxCallMinutes * 60_000 - this.clock()));
    if (this.dropped) return this.goOn();
    this.sayFixed(FIXED_LINES.greeting[this.settings.tone][this.language]);
    void this.save(false);
  }

  /** The line is back. Aria says so, then answers if the customer was still waiting for a reply. */
  private goOn(): void {
    const last = this.memory.at(-1)?.role;
    const sorry = FIXED_LINES.dropped[this.language];
    if (last !== "user" && last !== "tool") return this.sayFixed(`${sorry} ${FIXED_LINES.goOn[this.language]}`);
    const reply = this.startReply();
    this.say(reply, sorry);
    void this.think(reply);
  }

  /* ---------- From the browser ---------- */

  onAudio(pcm: Buffer): void {
    if (this.ended) return;
    this.trackVoice(pcm);
    this.stt?.send(pcm);
  }

  onMessage(message: ClientMessage): void {
    if (this.ended) return;
    switch (message.type) {
      case "settings": return this.changeSettings(cleanSettings(message.settings));
      case "playback_started": return this.onAudible(message.replyId);
      case "playback_ended": return this.onPlayed(message.replyId);
      case "end": return void this.end("CUSTOMER");
    }
  }

  private changeSettings(next: VoiceSettings): void {
    if (next.language !== this.settings.language && next.language !== "Auto") this.language = next.language;
    this.settings = next;
    this.rememberInstructions();
    this.deps.send({ type: "settings_applied", settings: next, atMs: this.clock() });
  }

  /* ---------- Hearing ---------- */

  private async connectStt(failed?: string): Promise<void> {
    try {
      const stt = await this.deps.openStt({
        onSpeechStart: () => this.onSpeechStart(),
        onSpeechEnd: () => this.onSpeechEnd(),
        onPartial: (text) => this.onPartial(text),
        onFinal: (text) => this.onFinal(text),
        onLost: (error) => void this.onSttLost(error),
      }, failed);
      if (this.ended) stt.close();
      else this.stt = stt;
    } catch (error) {
      this.fail("PROVIDER_DOWN", "Speech recognition is not available right now. Please try again in a few minutes.", error);
    }
  }

  private async onSttLost(error: Error): Promise<void> {
    const failed = this.stt?.provider;
    this.stt = null;
    if (this.ended) return;
    console.warn(`[call ${this.id}]`, error.message);
    if (++this.earLosses > MAX_EAR_LOSSES) {
      return this.fail("PROVIDER_DOWN", "Speech recognition keeps dropping. Please start a new call in a minute.", error);
    }
    this.deps.send({ type: "notice", message: "Speech recognition dropped for a moment. Reconnecting now." });
    await this.connectStt(failed);
  }

  /** Follows the loudness of the microphone to know when the customer really stopped talking. */
  private trackVoice(pcm: Buffer): void {
    const samples = Math.floor(pcm.length / 2);
    if (samples === 0) return;
    let sum = 0;
    for (let i = 0; i < samples; i++) sum += pcm.readInt16LE(i * 2) ** 2;
    const loudness = Math.sqrt(sum / samples);
    if (loudness > Math.max(this.noiseFloor * 3, 250)) this.lastVoiceAt = Date.now();
    // The floor drops quickly and rises slowly, so speech does not become the new "quiet".
    this.noiseFloor += (loudness - this.noiseFloor) * (loudness < this.noiseFloor ? 0.2 : 0.002);
  }

  /** Words take about a second to arrive. Until then Aria only lowers her voice, and raises it again if it was noise. */
  private onSpeechStart(): void {
    if (this.patience) this.answerIn(RESUMED_MS);
    this.hold(DUCK_MS);
    if (!this.reply?.audibleAt || this.reply.endAfter) return;
    clearTimeout(this.duckTimer);
    this.deps.send({ type: "duck", on: true });
    this.duckTimer = setTimeout(() => this.deps.send({ type: "duck", on: false }), DUCK_MS);
  }

  /** Without this, a cough or a late scrap of audio kept a finished reply waiting for RESUMED_MS. */
  private onSpeechEnd(): void {
    if (this.patience) this.answerIn(patienceMs(this.state.lastCustomerText));
    if (this.reply?.held) this.hold(WORDS_FOLLOW_MS);
  }

  private onPartial(text: string): void {
    if (this.ended) return;
    if (this.patience) this.answerIn(RESUMED_MS);
    if (this.reply?.held) this.hold(RESUMED_MS);
    this.restartSilenceTimer();
    if (this.reply?.audibleAt && isEcho(text, this.reply.text)) return;
    this.deps.send({ type: "partial", text });
    // Words stop Aria. A cough or a door makes no words, and "hmm" means go on.
    if (this.reply?.audibleAt && !this.reply.endAfter && wantsToSpeak(text)) this.interrupt();
  }

  private onFinal(text: string): void {
    if (this.ended || !text.trim()) return;
    const reply = this.reply;
    if (reply?.endAfter) return this.clearPartial();
    if (reply?.audibleAt) {
      if (isEcho(text, reply.text)) return this.clearPartial();
      if (isListeningSound(text)) {
        this.heldAnswer = text;
        return this.clearPartial();
      }
      this.interrupt();
    }
    // The customer paused, then kept going before hearing any answer: it is still the same turn.
    const unheard = reply !== null && !reply.audibleAt;
    const sameTurn = unheard || this.patience !== null;
    if (unheard) {
      this.forget(reply);
      this.stopReply();
    }
    this.takeTurn(text.trim(), sameTurn);
  }

  /** Words Aria decided to ignore should not stay on screen. */
  private clearPartial(): void {
    this.deps.send({ type: "partial", text: "" });
  }

  private takeTurn(text: string, sameTurn: boolean): void {
    this.checkedIn = false;
    this.heldAnswer = "";
    this.speechEndedAt = Date.now() - this.lastVoiceAt < LONGEST_TURN_END_MS ? this.lastVoiceAt : null;
    const heard = detectLanguage(text);
    if (heard) this.languagesHeard.push(heard);
    if (this.settings.language === "Auto") this.language = heard ?? this.language;

    const last = this.transcript.at(-1);
    if (sameTurn && last?.role === "customer") {
      last.text = joinParts(last.text, text);
      this.deps.send({ type: "line", line: last });
    } else {
      this.state.customerTurn++;
      this.addLine({ role: "customer", text });
    }
    const whole = this.transcript.at(-1)!.text;
    this.state.lastCustomerText = whole;
    if (sameTurn && this.memory.at(-1)?.role === "user") this.memory.pop();
    this.memory.push({ role: "user", content: clarifyNumbers(whole) });
    void this.save(false);
    this.answerIn(patienceMs(whole));
    if (this.state.verifiedOrderIds.size === 0 && phoneDigitsMayFollow(whole)) this.hold(DIGITS_MAY_FOLLOW_MS);
  }

  /** Starts the reply now, or a little later if the customer may not have finished. */
  private answerIn(ms: number): void {
    if (this.patience) clearTimeout(this.patience);
    this.patience = null;
    if (ms === 0) return void this.think(this.startReply());
    this.patience = setTimeout(() => {
      this.patience = null;
      void this.think(this.startReply());
    }, ms);
  }

  /** Keeps back a reply nobody has heard yet. If the customer goes on talking, it is dropped and never played. */
  private hold(ms: number): void {
    const reply = this.reply;
    const alreadyOut = reply !== null && reply.audioMs > 0 && !reply.held;
    if (!reply || reply.endAfter || alreadyOut) return;
    reply.held ??= [];
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => {
      const waiting = reply.held ?? [];
      reply.held = null;
      for (const send of waiting) send();
    }, ms);
  }

  private deliver(reply: Reply, send: () => void): void {
    if (reply.held) reply.held.push(send);
    else send();
  }

  /* ---------- Speaking ---------- */

  private startReply(endAfter: EndReason | null = null): Reply {
    clearTimeout(this.silenceTimer);
    const settings = this.settings;
    const id = ++this.replyCount;
    const style: VoiceStyle = { voice: settings.voice, speed: settings.speed, languageCode: this.language === "English" ? "en-IN" : "hi-IN" };
    const reply: Reply = {
      id, settings, language: this.language, endAfter, abort: new AbortController(), text: "", audioMs: 0,
      audibleAt: null, held: null, line: null, memory: null, audioComplete: false,
      marks: { heard: Date.now() },
      speech: this.deps.voice.speak(style, {
        onAudio: (pcm) => this.onSpeech(reply, pcm),
        onDone: () => this.onSpeechDone(reply),
        onError: (error) => {
          if (this.reply === reply) this.fail("PROVIDER_DOWN", "Aria's voice service stopped responding. Please start a new call in a minute.", error);
        },
      }),
    };
    this.reply = reply;
    this.setStatus("thinking");
    this.deps.send({ type: "reply_start", replyId: id, n: this.transcript.length + 1 });
    return reply;
  }

  private say(reply: Reply, piece: string): void {
    const text = cleanForSpeech(piece);
    if (!text) return;
    reply.marks.words ??= Date.now();
    reply.text = reply.text ? `${reply.text} ${text}` : text;
    reply.speech.say(pronounce(text));
    if (reply.line) {
      reply.line.text = reply.text;
      this.deps.send({ type: "line", line: reply.line });
    }
  }

  /** Greeting, check-in and goodbye. No model involved, so they are instant and always work. */
  private sayFixed(text: string, endAfter: EndReason | null = null): void {
    const reply = this.startReply(endAfter);
    reply.memory = { role: "assistant", content: text };
    this.memory.push(reply.memory);
    this.say(reply, text);
    reply.speech.finish();
  }

  private onSpeech(reply: Reply, pcm: Buffer): void {
    if (this.reply !== reply) return;
    reply.marks.audio ??= Date.now();
    const header = Buffer.alloc(4);
    header.writeUInt32LE(reply.id);
    this.deliver(reply, () => this.deps.sendAudio(Buffer.concat([header, pcm])));
    reply.audioMs += (pcm.length / 2 / TTS_SAMPLE_RATE) * 1000;
  }

  private onSpeechDone(reply: Reply): void {
    if (this.reply !== reply) return;
    this.deliver(reply, () => {
      reply.audioComplete = true;
      this.deps.send({ type: "reply_end", replyId: reply.id });
      // If the browser never reports the end, do not wait for ever.
      const left = reply.audibleAt ? reply.audioMs - (Date.now() - reply.audibleAt) : reply.audioMs;
      clearTimeout(this.playbackTimer);
      this.playbackTimer = setTimeout(() => this.onPlayed(reply.id), Math.max(0, left) + 3000);
    });
  }

  private onAudible(replyId: number): void {
    const reply = this.reply;
    if (!reply || reply.id !== replyId || reply.audibleAt) return;
    reply.audibleAt = Date.now();
    const answersCustomer = this.transcript.at(-1)?.role === "customer";
    reply.line = this.addLine({
      role: "aria", text: reply.text, speed: reply.settings.speed, tone: reply.settings.tone,
      ...(answersCustomer && this.speechEndedAt !== null && { latencyMs: reply.audibleAt - this.speechEndedAt }),
    });
    this.setStatus("speaking");
    if (answersCustomer) this.logTiming(reply);
  }

  private logTiming({ id, marks, audibleAt }: Reply): void {
    const { heard, words = heard, audio = words } = marks;
    const endOfTurn = this.speechEndedAt === null ? "?" : heard - this.speechEndedAt;
    console.log(`[call ${this.id}] reply ${id}: end of turn ${endOfTurn} ms, model and tools ${words - heard} ms, voice ${audio - words} ms, browser ${audibleAt! - audio} ms`);
  }

  private onPlayed(replyId: number): void {
    const reply = this.reply;
    if (!reply || reply.id !== replyId || !reply.audioComplete) return;
    clearTimeout(this.playbackTimer);
    this.reply = null;
    if (reply.endAfter) return void this.end(reply.endAfter);
    this.setStatus("listening");
    this.restartSilenceTimer();
    const answer = this.heldAnswer;
    this.heldAnswer = "";
    if (answer && ENDS_WITH_QUESTION.test(reply.text)) this.takeTurn(answer, false);
    void this.save(false);
  }

  /** The customer talked over Aria: stop the sound, and remember only what they heard. */
  private interrupt(): void {
    const reply = this.reply;
    if (!reply?.audibleAt) return;
    const heard = this.cutLine(reply);
    this.forget(reply);
    // Only "…" marks the cut: the model once read a longer note aloud.
    this.memory.push({ role: "assistant", content: `${heard}…` });
    // If they cut in before hearing which order it is about, their "yes" cannot count.
    const pending = this.state.pendingCancel;
    if (pending && !heard.includes(pending.orderId)) this.state.pendingCancel = null;
    this.stopReply();
    this.setStatus("listening");
    this.restartSilenceTimer();
  }

  /** Shortens Aria's transcript line to what the customer heard, and returns that. */
  private cutLine(reply: Reply): string {
    const heard = heardPart(reply.text, Date.now() - (reply.audibleAt ?? Date.now()), this.expectedMs(reply));
    if (reply.line) {
      Object.assign(reply.line, { text: heard || "…", interrupted: true });
      this.deps.send({ type: "line", line: reply.line });
    }
    return heard;
  }

  /** The model must not believe it said something the customer never heard. */
  private forget(reply: Reply): void {
    const at = reply.memory ? this.memory.indexOf(reply.memory) : -1;
    if (at >= 0) this.memory.splice(at, 1);
  }

  /** Audio still being made is estimated at about 14 characters a second. */
  private expectedMs(reply: Reply): number {
    return reply.audioComplete ? reply.audioMs : Math.max(reply.audioMs, (reply.text.length / 14 / reply.settings.speed) * 1000);
  }

  private stopReply(): void {
    clearTimeout(this.playbackTimer);
    clearTimeout(this.duckTimer);
    clearTimeout(this.holdTimer);
    const reply = this.reply;
    if (!reply) return;
    this.reply = null;
    reply.abort.abort();
    reply.speech.cancel();
    this.deps.send({ type: "interrupt", replyId: reply.id });
  }

  /* ---------- Thinking ---------- */

  private async think(reply: Reply): Promise<void> {
    const { signal } = reply.abort;
    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const { entry, calls } = await this.askModel(reply);
        if (calls.length === 0) break;
        const results: ChatMessage[] = [];
        for (const call of calls) results.push(await this.useTool(call));
        // Added in one step: a tool call without its result right after it is an error for the model.
        this.memory.push(entry, ...results);
        void this.save(false);
        signal.throwIfAborted();
      }
      if (!reply.text) this.say(reply, FIXED_LINES.repeat[reply.language]);
      this.modelFailures = 0;
      if (this.state.handoff) reply.endAfter = "HANDOFF";
      reply.speech.finish();
    } catch (error) {
      if (signal.aborted || this.ended) return;
      console.error(`[call ${this.id}] model failed:`, error);
      if (++this.modelFailures >= 2) {
        return this.fail("PROVIDER_DOWN", "Aria's language model is not responding. Please start a new call in a minute.", error);
      }
      this.deps.send({ type: "notice", message: "The language model did not answer. Aria will ask you to repeat that." });
      if (!reply.text) this.say(reply, FIXED_LINES.trouble[reply.language]);
      reply.speech.finish();
    }
  }

  /** One request to the model. Speaks the text as it arrives and returns any tools it wants. */
  private async askModel(reply: Reply): Promise<{ entry: ChatMessage; calls: ToolCall[] }> {
    const prompt: ChatMessage = { role: "system", content: buildPrompt(reply.settings, reply.language) };
    const splitter = new SentenceSplitter();
    const entry: Extract<ChatMessage, { role: "assistant" }> = { role: "assistant", content: null };
    let calls: ToolCall[] = [];
    const spoken: string[] = [];
    const closing = isClosing(this.state.lastCustomerText);
    const speak = (piece: string) => {
      // She may say bye only after the customer has wrapped up. Otherwise it would sound like hanging up on them.
      if ((reply.text && isFiller(piece)) || (!closing && !this.state.handoff && /^(good ?)?bye[!.]*$/i.test(piece.trim()))) return;
      this.say(reply, piece);
      spoken.push(cleanForSpeech(piece));
    };
    const stream: AsyncGenerator<ChatEvent> = this.deps.chat({
      messages: [prompt, ...this.withReminder(reply)], tools: TOOL_SPECS, signal: reply.abort.signal,
      onBackup: (failed, using, error) => {
        console.warn(`[call ${this.id}] ${failed} failed, using ${using}:`, error.message);
        this.deps.send({ type: "notice", message: `${failed} is not answering, so ${using} is replying instead.` });
      },
    });
    for await (const event of stream) {
      reply.abort.signal.throwIfAborted();
      if (event.type === "tool_calls") {
        calls = event.calls;
      } else {
        for (const piece of splitter.push(event.text)) speak(piece);
      }
    }
    for (const piece of splitter.flush()) speak(piece);
    if (calls.length === 0 && closing && saysGoodbye(reply.text)) reply.endAfter ??= "ARIA";

    entry.content = spoken.join(" ") || null;
    if (calls.length > 0) {
      entry.tool_calls = calls;
    } else if (entry.content) {
      this.memory.push(entry);
      reply.memory = entry;
    }
    return { entry, calls };
  }

  /** Attached to the customer's latest words: this model ignores a separate instruction at the end. */
  private withReminder(reply: Reply): ChatMessage[] {
    const messages = [...this.memory];
    const at = messages.findLastIndex((m) => m.role === "user");
    const latest = messages[at];
    if (latest) messages[at] = { role: "user", content: `${latest.content}\n\n${replyReminder(reply.language, reply.settings)}` };
    return messages;
  }

  private async useTool(call: ToolCall): Promise<ChatMessage> {
    let args: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(call.function.arguments || "{}");
      if (typeof parsed === "object" && parsed !== null) args = parsed as Record<string, unknown>;
    } catch {
      // Broken arguments become empty ones, and the tool answers by asking for what is missing.
    }
    const before = this.state.events.length;
    const handedOff = this.state.handoff !== null;
    const result = await runTool(call.function.name, args, this.state, this.deps.store);
    for (const event of this.state.events.slice(before)) this.deps.send({ type: "tool", event });
    if (result.code === "CANCELLED") this.deps.send({ type: "orders", orders: await this.deps.store.listOrders() });
    if (this.state.handoff && !handedOff) this.deps.send({ type: "handoff", handoff: this.state.handoff });
    return { role: "tool", tool_call_id: call.id, content: JSON.stringify(result) };
  }

  /* ---------- Silence, saving and ending ---------- */

  private restartSilenceTimer(): void {
    clearTimeout(this.silenceTimer);
    if (this.reply || this.ended || this.patience) return;
    this.silenceTimer = setTimeout(() => {
      if (this.checkedIn) return this.sayFixed(FIXED_LINES.silenceGoodbye[this.language], "SILENCE");
      this.checkedIn = true;
      this.sayFixed(FIXED_LINES.checkIn[this.language]);
    }, this.deps.silenceMs ?? SILENCE_MS);
  }

  private fail(code: ErrorCode, message: string, cause: unknown): void {
    if (this.ended) return;
    console.error(`[call ${this.id}] ${code}:`, cause instanceof Error ? cause.message : cause);
    this.deps.send({ type: "error", code, message });
    void this.end("ERROR");
  }

  async end(reason: EndReason): Promise<void> {
    if (this.ended) return;
    this.stopEverything();
    await this.close(reason);
  }

  /** The connection dropped. Everything stops, but the call stays open so that the browser can come back to it. */
  async pause(): Promise<void> {
    if (this.ended) return;
    const reply = this.reply;
    if (reply?.endAfter) return this.end(reply.endAfter); // she was already saying goodbye
    const heardAll = reply?.audibleAt && reply.audioComplete && Date.now() - reply.audibleAt >= reply.audioMs;
    if (reply && !heardAll) {
      this.cutLine(reply);
      this.forget(reply);
    }
    this.stopEverything();
    await this.save(false);
  }

  /** The browser did not come back after `pause`. */
  giveUp(): Promise<void> {
    return this.close("DISCONNECTED");
  }

  private stopEverything(): void {
    this.ended = true;
    for (const timer of [this.silenceTimer, this.limitTimer, this.playbackTimer, this.duckTimer, this.patience ?? undefined]) clearTimeout(timer);
    this.stopReply();
    this.stt?.close();
    this.deps.voice.close();
  }

  private async close(reason: EndReason): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (!(await this.save(true, reason))) return; // the call went on over another connection
    this.deps.send({ type: "call_ended", callId: this.id, reason });
    this.deps.onEnded(this.id);
  }

  /** Notes can change mid-call. An offer is allowed if any version contained it. */
  allInstructions(): string {
    return [...this.instructions].join("\n");
  }

  /** Everything needed to write the record and the score after the call. */
  snapshot() {
    return { state: this.state, transcript: this.transcript, settings: this.settings, language: mostCommon(this.languagesHeard) ?? this.language };
  }

  /** Saves run one after another, so an older one can never overwrite a newer one. */
  private save(ended: boolean, reason: EndReason | null = null): Promise<boolean> {
    this.saving = this.saving.then(() => this.write(ended, reason));
    return this.saving;
  }

  /** False only if a newer connection now has this call. */
  private async write(ended: boolean, reason: EndReason | null): Promise<boolean> {
    try {
      return await this.deps.store.saveCall(this.id, this.dropped?.connection ?? 1, {
        endReason: reason, transcript: this.transcript, events: this.state.events, handoff: this.state.handoff,
        record: null, quality: null, overview: null, customInstructions: this.allInstructions(),
      }, ended ? null : this.resumeData());
    } catch (error) {
      console.error(`[call ${this.id}] could not save:`, error);
      if (ended) this.deps.send({ type: "notice", message: "This call could not be saved to history." });
      return true;
    }
  }

  private resumeData(): ResumeData {
    const { customerTurn, line, lastCustomerText, verifiedCustomer, activeOrderId, failedVerifications, verifiedOrderIds } = this.state;
    return {
      startedAt: this.startedAt, settings: this.settings, language: this.language, languagesHeard: this.languagesHeard,
      instructions: [...this.instructions], memory: this.memory, verifiedOrderIds: [...verifiedOrderIds],
      rules: { customerTurn, line, lastCustomerText, verifiedCustomer, activeOrderId, failedVerifications },
    };
  }

  private addLine(line: Omit<TranscriptLine, "n" | "atMs">): TranscriptLine {
    const full: TranscriptLine = { n: this.transcript.length + 1, atMs: this.clock(), ...line };
    this.transcript.push(full);
    this.state.line = full.n;
    this.deps.send({ type: "line", line: full });
    return full;
  }

  private setStatus(status: CallStatus): void {
    this.deps.send({ type: "status", status });
  }

  private clock(): number {
    return Date.now() - this.startedAt;
  }
}
