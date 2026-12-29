// One phone call: the microphone, the socket and the speaker working together.
// It knows nothing about React. It reports everything through `emit`.
import type { ClientMessage, ServerMessage } from "../../../server/protocol.ts";
import type { VoiceSettings } from "../../../server/domain/types.ts";
import { openMicrophone, type Microphone } from "../audio/microphone.ts";
import { Speaker } from "../audio/speaker.ts";
import type { Voices } from "../audio/voices.ts";
import { clock } from "../lib/format.ts";
import {
  CALL_OVER, CONNECT_FAILED, CONNECT_TIMEOUT, droppedAt, END_NOT_CONFIRMED, MIC_UNPLUGGED, microphoneProblem, NOT_SECURE,
  serverProblem, type Problem,
} from "../lib/problems.ts";
import { StripRecorder } from "../strip/recorder.ts";

const CONNECT_TIMEOUT_MS = 10_000;
const END_TIMEOUT_MS = 10_000;
/** The server says something twice a second. After this much silence the line is dead, even if Chrome has not noticed. */
const SILENT_MS = 2_500;
/** How long one attempt to reconnect may take, and the pause before the next one. */
const ATTEMPT_MS = 5_000;
const RETRY_PAUSE_MS = 500;
/** The server keeps a dropped call open for 20 seconds. */
const GIVE_UP_MS = 18_000;

/** idle -> asking (microphone prompt) -> connecting -> live <-> reconnecting -> ending -> idle */
export type Phase = "idle" | "asking" | "connecting" | "live" | "reconnecting" | "ending";

export type CallEvent =
  | ServerMessage
  | { type: "phase"; phase: Phase }
  | { type: "live"; callId: string; startedAt: number; voices: Voices; settings: VoiceSettings }
  | { type: "settings_sent"; settings: VoiceSettings }
  | { type: "problem"; problem: Problem }
  /** The last event of every call, however it ended. */
  | { type: "closed"; lengthMs: number | null };

export class CallSession {
  private readonly emit: (event: CallEvent) => void;
  private settings: VoiceSettings;
  private phase: Phase = "idle";
  private closed = false;

  private microphone: Microphone | null = null;
  private socket: WebSocket | null = null;
  private speaker: Speaker | null = null;
  private recorder: StripRecorder | null = null;
  private timeout: number | undefined;
  private startedAt = 0;

  /** Both come from the server, to go on with the same call if the connection drops. */
  private callId = "";
  private key = "";
  private lastHeard = 0;
  /** When the connection dropped. Null while it works. */
  private lostAt: number | null = null;
  private watch: number | undefined;
  private retry: number | undefined;

  constructor(settings: VoiceSettings, emit: (event: CallEvent) => void) {
    this.settings = settings;
    this.emit = emit;
  }

  async start(): Promise<void> {
    if (!window.isSecureContext || !navigator.mediaDevices) return this.fail(NOT_SECURE);
    this.setPhase("asking");
    try {
      const microphone = await openMicrophone({
        onChunk: (pcm) => { if (this.phase === "live") this.socket?.send(pcm); },
        onLost: () => this.microphoneLost(),
      });
      if (this.closed) return microphone.close(); // cancelled while the prompt was open
      this.microphone = microphone;
    } catch (error) {
      return this.fail(microphoneProblem(error));
    }
    this.connect();
  }

  private connect(): void {
    this.setPhase("connecting");
    this.timeout = window.setTimeout(() => this.fail(CONNECT_TIMEOUT), CONNECT_TIMEOUT_MS);
    this.openSocket(() => ({ type: "start", settings: this.settings }));
  }

  private openSocket(hello: () => ClientMessage): void {
    const scheme = window.location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${scheme}://${window.location.host}/ws`);
    const isCurrent = () => this.socket === socket && !this.closed; // a replaced connection may still wake up
    socket.binaryType = "arraybuffer";
    socket.onopen = () => { if (isCurrent()) this.send(hello()); };
    socket.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
      if (!isCurrent()) return;
      this.lastHeard = Date.now();
      if (typeof event.data === "string") this.receive(JSON.parse(event.data) as ServerMessage);
      else this.speaker?.play(event.data);
    };
    // `onclose` always follows `onerror`, so one handler covers a failed, dropped or refused connection.
    socket.onclose = () => {
      if (!isCurrent()) return;
      if (this.phase === "connecting") this.fail(CONNECT_FAILED);
      else this.reconnect();
    };
    this.socket = socket;
  }

  /** The line is dead. Opens a new one and goes on with the same call. The server remembers everything. */
  private reconnect(): void {
    const now = Date.now();
    const first = this.lostAt === null;
    this.lostAt ??= now;
    const dead = this.socket;
    this.socket = null;
    dead?.close();
    if (this.phase === "live") this.setPhase("reconnecting");
    this.lastHeard = now;
    window.clearTimeout(this.retry);
    this.retry = window.setTimeout(() => this.openSocket(() => ({
      type: "resume", callId: this.callId, key: this.key, settings: this.settings, end: this.phase === "ending",
    })), first ? 0 : RETRY_PAUSE_MS);
  }

  private checkLine(): void {
    if (this.lostAt !== null && Date.now() - this.lostAt > GIVE_UP_MS) return this.fail(droppedAt(clock(this.lostAt - this.startedAt)));
    if (Date.now() - this.lastHeard > (this.lostAt === null ? SILENT_MS : ATTEMPT_MS)) this.reconnect();
  }

  private receive(message: ServerMessage): void {
    switch (message.type) {
      case "ready":
        this.goLive(message.callId, message.key, message.sampleRate);
        return;
      case "resumed":
        this.lostAt = null;
        if (this.phase === "ending") this.send({ type: "end" }); // End was pressed while the line was coming back
        else this.setPhase("live");
        break;
      case "reply_start":
        this.speaker?.startReply(message.replyId);
        break;
      case "reply_end":
        this.speaker?.complete(message.replyId);
        break;
      case "duck":
        this.speaker?.duck(message.on);
        break;
      case "interrupt":
        this.speaker?.interrupt(message.replyId);
        break;
      case "error":
        if (message.code === "CALL_OVER") return this.tooLate();
        return this.serverFailed(serverProblem(message.code, message.message));
      case "call_ended":
        this.emit(message);
        return this.finish();
    }
    this.emit(message);
  }

  private goLive(callId: string, key: string, sampleRate: number): void {
    if (!this.microphone) return;
    window.clearTimeout(this.timeout);
    this.callId = callId;
    this.key = key;
    this.watch = window.setInterval(() => this.checkLine(), 250);
    this.speaker = new Speaker(sampleRate, {
      onStarted: (replyId) => this.send({ type: "playback_started", replyId }),
      onEnded: (replyId, playedMs) => this.send({ type: "playback_ended", replyId, playedMs }),
    });
    this.startedAt = Date.now();
    const voices = { customer: this.microphone.analyser, aria: this.speaker.analyser };
    this.recorder = new StripRecorder(voices.customer, voices.aria);
    this.setPhase("live");
    this.emit({ type: "live", callId, startedAt: this.startedAt, settings: this.settings, voices });
  }

  updateSettings(settings: VoiceSettings): void {
    this.settings = settings; // while connecting, `start` will carry the newest values
    if (this.phase !== "live") return;
    this.send({ type: "settings", settings });
    this.emit({ type: "settings_sent", settings });
  }

  /** The End call button. Before the call is live it simply cancels. */
  end(): void {
    if (this.phase === "ending") return;
    if (this.phase !== "live" && this.phase !== "reconnecting") return this.finish();
    this.setPhase("ending");
    this.send({ type: "end" });
    this.timeout = window.setTimeout(() => this.fail(END_NOT_CONFIRMED), END_TIMEOUT_MS);
  }

  private microphoneLost(): void {
    if (this.closed) return;
    this.emit({ type: "problem", problem: MIC_UNPLUGGED(this.elapsed()) });
    this.end(); // the server still writes the record
  }

  /** The call ended while the line was down. If the customer had pressed End, that is what they wanted. */
  private tooLate(): void {
    if (this.phase !== "ending") return this.fail(CALL_OVER);
    this.emit({ type: "call_ended", callId: this.callId, reason: "CUSTOMER" });
    this.finish();
  }

  /** The server says it cannot continue. If the call had started, `call_ended` comes next. */
  private serverFailed(problem: Problem): void {
    if (this.phase !== "live" && this.phase !== "ending") return this.fail(problem);
    this.emit({ type: "problem", problem });
    this.setPhase("ending");
    window.clearTimeout(this.timeout);
    this.timeout = window.setTimeout(() => this.finish(), END_TIMEOUT_MS);
  }

  private fail(problem: Problem): void {
    if (this.closed) return;
    this.emit({ type: "problem", problem });
    this.finish();
  }

  /** Every call ends here, exactly once. Turns off the microphone and sends the strip. */
  private finish(): void {
    if (this.closed) return;
    this.closed = true;
    window.clearTimeout(this.timeout);
    window.clearTimeout(this.retry);
    window.clearInterval(this.watch);
    this.recorder?.stop();
    if (this.recorder) this.send({ type: "strip", ...this.recorder.result() });
    this.socket?.close(); // anything already sent is still delivered
    this.speaker?.close();
    this.microphone?.close();
    this.setPhase("idle");
    this.emit({ type: "closed", lengthMs: this.startedAt ? Date.now() - this.startedAt : null });
  }

  private send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private setPhase(phase: Phase): void {
    this.phase = phase;
    this.emit({ type: "phase", phase });
  }

  private elapsed(): string {
    return clock(Date.now() - this.startedAt);
  }
}
