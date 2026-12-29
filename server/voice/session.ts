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
import { TTS_SAMPLE_RATE, type ReplyEvents, type SpokenReply, type VoiceStyle } from "./tts.ts";

export interface CallStore extends OrderStore {
  listOrders(): Promise<Order[]>;
  saveCall(id: string, body: CallBody, ended: boolean): Promise<void>;
}
export interface CallDeps {
  store: CallStore;
  chat: typeof streamChat;
  openStt: typeof openStt;
  voice: { prepare(): void; close(): void; speak(style: VoiceStyle, events: ReplyEvents): Pick<SpokenReply, "say" | "finish" | "cancel"> };
  send(message: ServerMessage): void;
  sendAudio(frame: Buffer): void;
  /** Called once, after everything about the call is saved. */
  onEnded(id: string): void;
  /** Shortened in tests. */
  silenceMs?: number;
}

const SILENCE_MS = 8000;
const MAX_TOOL_ROUNDS = 4;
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
  line: TranscriptLine | null;
  /** The model's own record of this reply, shortened if Aria is interrupted. */
  memory: { role: "assistant"; content: string | null } | null;
  audioComplete: boolean;
  endAfter: EndReason | null;
}

/** The record names one language per call: the one the customer used most, not the one they ended in. */
function mostCommon<T>(values: T[]): T | undefined {
  const count = (value: T) => values.filter((v) => v === value).length;
  return values.reduce<T | undefined>((best, value) => (best === undefined || count(value) > count(best) ? value : best), undefined);
}

export class CallSession {
  readonly id: string;
  private readonly deps: CallDeps;
  private readonly startedAt = Date.now();
  private readonly state: CallState = newCallState();
  private readonly transcript: TranscriptLine[] = [];
  private readonly memory: ChatMessage[] = [];
  private settings: VoiceSettings;
  private language: SpokenLanguage;
  private stt: (SttStream & { provider: string }) | null = null;
  private reply: Reply | null = null;
  private replyCount = 0;
  private heldAnswer = "";
  private checkedIn = false;
  private modelFailures = 0;
  private ended = false;
  private silenceTimer: NodeJS.Timeout | undefined;
  private limitTimer: NodeJS.Timeout | undefined;
  private playbackTimer: NodeJS.Timeout | undefined;
  private duckTimer: NodeJS.Timeout | undefined;
  /** When the last loud microphone audio arrived. The response-time clock starts here. */
  private lastVoiceAt = Date.now();
  private noiseFloor = 200;
  /** Null when the microphone was too quiet to tell, so no made-up response time is shown. */
  private speechEndedAt: number | null = null;
  private saving: Promise<void> = Promise.resolve();
  private readonly instructions = new Set<string>();
  private readonly languagesHeard: SpokenLanguage[] = [];

  constructor(id: string, settings: VoiceSettings, deps: CallDeps) {
    this.id = id;
    this.settings = settings;
    this.deps = deps;
    this.language = settings.language === "Auto" ? "English" : settings.language;
    this.rememberInstructions();
  }

  private rememberInstructions(): void {
    if (this.settings.customInstructions.trim()) this.instructions.add(this.settings.customInstructions.trim());
  }

  async start(): Promise<void> {
    this.deps.voice.prepare();
    await this.connectStt();
    if (this.ended) return;
    this.deps.send({ type: "ready", callId: this.id, startedAt: new Date(this.startedAt).toISOString(), sampleRate: TTS_SAMPLE_RATE });
    this.deps.send({ type: "orders", orders: await this.deps.store.listOrders() });
    this.limitTimer = setTimeout(() => {
      this.stopReply();
      this.sayFixed(FIXED_LINES.timeLimit[this.language], "TIME_LIMIT");
    }, config.maxCallMinutes * 60_000);
    this.sayFixed(FIXED_LINES.greeting[this.settings.tone][this.language]);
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

  private async connectStt(skip?: string): Promise<void> {
    try {
      const stt = await this.deps.openStt({
        onSpeechStart: () => this.onSpeechStart(),
        onPartial: (text) => this.onPartial(text),
        onFinal: (text) => this.onFinal(text),
        onLost: (error) => void this.onSttLost(error),
      }, skip);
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
    this.deps.send({ type: "notice", message: "Speech recognition dropped. Switching to the backup." });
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
    if (!this.reply?.audibleAt || this.reply.endAfter) return;
    clearTimeout(this.duckTimer);
    this.deps.send({ type: "duck", on: true });
    this.duckTimer = setTimeout(() => this.deps.send({ type: "duck", on: false }), DUCK_MS);
  }

  private onPartial(text: string): void {
    if (this.ended) return;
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
    const sameTurn = reply !== null && !reply.audibleAt;
    if (sameTurn) {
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
      last.text += ` ${text}`;
      this.deps.send({ type: "line", line: last });
    } else {
      this.state.customerTurn++;
      this.addLine({ role: "customer", text });
    }
    this.state.lastCustomerText = this.transcript.at(-1)!.text;
    this.memory.push({ role: "user", content: clarifyNumbers(text) });
    void this.think(this.startReply());
  }

  /* ---------- Speaking ---------- */

  private startReply(endAfter: EndReason | null = null): Reply {
    clearTimeout(this.silenceTimer);
    const settings = this.settings;
    const id = ++this.replyCount;
    const style: VoiceStyle = { voice: settings.voice, speed: settings.speed, languageCode: this.language === "English" ? "en-IN" : "hi-IN" };
    const reply: Reply = {
      id, settings, language: this.language, endAfter, abort: new AbortController(), text: "", audioMs: 0,
      audibleAt: null, line: null, memory: null, audioComplete: false,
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
    const header = Buffer.alloc(4);
    header.writeUInt32LE(reply.id);
    this.deps.sendAudio(Buffer.concat([header, pcm]));
    reply.audioMs += (pcm.length / 2 / TTS_SAMPLE_RATE) * 1000;
  }

  private onSpeechDone(reply: Reply): void {
    if (this.reply !== reply) return;
    reply.audioComplete = true;
    this.deps.send({ type: "reply_end", replyId: reply.id });
    // If the browser never reports the end, do not wait for ever.
    const left = reply.audibleAt ? reply.audioMs - (Date.now() - reply.audibleAt) : reply.audioMs;
    clearTimeout(this.playbackTimer);
    this.playbackTimer = setTimeout(() => this.onPlayed(reply.id), Math.max(0, left) + 3000);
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
    const heard = heardPart(reply.text, Date.now() - reply.audibleAt, this.expectedMs(reply));
    if (reply.line) {
      Object.assign(reply.line, { text: heard, interrupted: true });
      this.deps.send({ type: "line", line: reply.line });
    }
    this.forget(reply);
    this.memory.push({ role: "assistant", content: `${heard} [interrupted by the customer]` });
    // If they cut in before hearing which order it is about, their "yes" cannot count.
    const pending = this.state.pendingCancel;
    if (pending && !heard.includes(pending.orderId)) this.state.pendingCancel = null;
    this.stopReply();
    this.setStatus("listening");
    this.restartSilenceTimer();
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
    if (this.reply || this.ended) return;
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
    this.ended = true;
    for (const timer of [this.silenceTimer, this.limitTimer, this.playbackTimer, this.duckTimer]) clearTimeout(timer);
    this.stopReply();
    this.stt?.close();
    this.deps.voice.close();
    await this.save(true, reason);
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
  private save(ended: boolean, reason: EndReason | null = null): Promise<void> {
    this.saving = this.saving.then(() => this.write(ended, reason));
    return this.saving;
  }

  private async write(ended: boolean, reason: EndReason | null): Promise<void> {
    try {
      await this.deps.store.saveCall(this.id, {
        endReason: reason, transcript: this.transcript, events: this.state.events, handoff: this.state.handoff,
        record: null, quality: null, overview: null, customInstructions: this.allInstructions(),
      }, ended);
    } catch (error) {
      console.error(`[call ${this.id}] could not save:`, error);
      if (ended) this.deps.send({ type: "notice", message: "This call could not be saved to history." });
    }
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
