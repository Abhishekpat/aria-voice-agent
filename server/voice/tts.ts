// Text to speech with Sarvam. One socket per reply: Sarvam has no "cancel" message, so
// interrupting Aria means closing her socket. The next socket is opened in advance to hide the cost.
import WebSocket from "ws";
import { config } from "../config.ts";

export const TTS_SAMPLE_RATE = 24_000;
const SOCKET_URL = "wss://api.sarvam.ai/text-to-speech/ws?model=bulbul:v4-flash&send_completion_event=true";
const PING_MS = 20_000;
const CONNECT_TIMEOUT_MS = 5000;

export interface VoiceStyle {
  voice: string;
  speed: number;
  /** Decides how numbers are read: "850" as English or as Hindi. */
  languageCode: "en-IN" | "hi-IN";
}
export interface ReplyEvents {
  onAudio(pcm: Buffer): void;
  onDone(): void;
  onError(error: Error): void;
}

const configMessage = (style: VoiceStyle) => JSON.stringify({
  type: "config",
  data: {
    language_code: style.languageCode, speaker: style.voice, pace: style.speed,
    speech_sample_rate: TTS_SAMPLE_RATE, output_audio_codec: "linear16",
    enable_preprocessing: true, min_buffer_size: 30, max_chunk_length: 150,
  },
});

function connect(): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(SOCKET_URL, {
      headers: { "Api-Subscription-Key": config.sarvamKey }, handshakeTimeout: CONNECT_TIMEOUT_MS,
    });
    const ping = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "ping" }));
    }, PING_MS);
    socket.once("open", () => resolve(socket));
    socket.once("close", () => clearInterval(ping));
    socket.on("error", (error) => reject(new Error(`Sarvam voice: ${error.message}`)));
  });
}

/** Aria's voice for one call. */
export class Voice {
  private spare: Promise<WebSocket> | null = null;
  private closed = false;

  /** Opens the socket for the next reply, so that reply does not wait for a handshake. */
  prepare(): void {
    if (this.spare || this.closed) return;
    const spare = connect();
    this.spare = spare;
    const forget = () => { if (this.spare === spare) this.spare = null; };
    spare.then((socket) => socket.once("close", forget), forget);
  }

  speak(style: VoiceStyle, events: ReplyEvents): SpokenReply {
    this.prepare();
    const socket = this.spare ?? connect();
    this.spare = null;
    const reply = new SpokenReply(socket, style, events);
    this.prepare();
    return reply;
  }

  close(): void {
    this.closed = true;
    this.spare?.then((socket) => socket.close(), () => {});
    this.spare = null;
  }
}

/** One reply being spoken. Text goes in piece by piece, audio comes out as it is ready. */
export class SpokenReply {
  private socket: WebSocket | null = null;
  private readonly pieces: string[] = [];
  /** Pieces whose audio has fully arrived. Sarvam answers every flush with one "final". */
  private finished = 0;
  private lastText = false;
  private over = false;
  private retried = false;
  private readonly style: VoiceStyle;
  private readonly events: ReplyEvents;

  private readonly reconnect: () => Promise<WebSocket>;

  /** `reconnect` is replaced in tests. */
  constructor(connecting: Promise<WebSocket>, style: VoiceStyle, events: ReplyEvents, reconnect = connect) {
    this.reconnect = reconnect;
    this.style = style;
    this.events = events;
    this.use(connecting);
  }

  /** Each piece is flushed so it is spoken now, not when the buffer fills. */
  say(text: string): void {
    if (this.over) return;
    this.pieces.push(text);
    this.sendPiece(text);
  }

  /** No more text is coming. onDone fires when the last audio has arrived. */
  finish(): void {
    this.lastText = true;
    this.checkDone();
  }

  cancel(): void {
    this.over = true;
    this.socket?.close();
  }

  private use(connecting: Promise<WebSocket>): void {
    connecting.then((socket) => {
      if (this.over) return socket.close();
      this.socket = socket;
      const failed = (error: Error) => { if (this.socket === socket) this.fail(error); };
      socket.on("message", (data) => { if (this.socket === socket) this.receive(String(data)); });
      socket.on("error", failed);
      socket.on("close", (code) => failed(new Error(`Sarvam voice closed early (${code})`)));
      socket.send(configMessage(this.style));
      for (const piece of this.pieces.slice(this.finished)) this.sendPiece(piece);
    }, (error: Error) => this.fail(error));
  }

  private sendPiece(text: string): void {
    if (!this.socket) return; // sent by use() once connected
    this.socket.send(JSON.stringify({ type: "text", data: { text } }));
    this.socket.send(JSON.stringify({ type: "flush" }));
  }

  private receive(raw: string): void {
    if (this.over) return;
    const message = JSON.parse(raw) as { type: string; data?: { audio?: string; event_type?: string; message?: string } };
    if (message.type === "audio" && message.data?.audio) this.events.onAudio(Buffer.from(message.data.audio, "base64"));
    if (message.type === "event" && message.data?.event_type === "final") {
      this.finished++;
      this.checkDone();
    }
    if (message.type === "error") this.fail(new Error(`Sarvam voice: ${message.data?.message ?? "unknown error"}`));
  }

  private checkDone(): void {
    if (this.over || !this.lastText || this.finished < this.pieces.length) return;
    this.over = true;
    this.socket?.close();
    this.events.onDone();
  }

  /** One failure is retried on a new connection, from the first piece that had not been spoken. */
  private fail(error: Error): void {
    if (this.over) return;
    const broken = this.socket;
    this.socket = null;
    broken?.close();
    if (!this.retried) {
      this.retried = true;
      console.warn("[tts] trying again after:", error.message);
      return this.use(this.reconnect());
    }
    this.over = true;
    this.events.onError(error);
  }
}

/** Speaks one sentence and returns it whole. Used for voice previews. */
export function speakOnce(text: string, style: VoiceStyle): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => { reply.cancel(); reject(new Error("The voice service took too long")); }, 10_000);
    const reply = new SpokenReply(connect(), style, {
      onAudio: (pcm) => chunks.push(pcm),
      onDone: () => { clearTimeout(timer); resolve(Buffer.concat(chunks)); },
      onError: (error) => { clearTimeout(timer); reject(error); },
    });
    reply.say(text);
    reply.finish();
  });
}
