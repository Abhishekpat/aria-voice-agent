// Speech to text. Two providers behind one small interface; each is the other's backup.
import WebSocket from "ws";
import { config } from "../config.ts";

export interface SttEvents {
  /** A voice was sensed. Comes well before the first words, and sometimes turns out to be noise. */
  onSpeechStart(): void;
  /** The voice stopped. If it said any words, onFinal follows at once. Deepgram has no such signal. */
  onSpeechEnd(): void;
  /** Words so far in the current sentence. Also how Aria notices she is being talked over. */
  onPartial(text: string): void;
  /** The customer finished a turn. */
  onFinal(text: string): void;
  /** The connection failed or closed. Not called after close(). */
  onLost(error: Error): void;
}
export interface SttStream {
  send(pcm: Buffer): void;
  close(): void;
}
export type EarProvider = { name: string; key: string; open(events: SttEvents): Promise<SttStream> };

// No hint words on purpose. With "COD" and "serum" as hints, "cancel कर दो" was heard as "COD कर दो" and
// "toner" as "serum". The same recordings without hints were all heard correctly.
const CONNECT_TIMEOUT_MS = 5000;

/** Opens a socket and resolves once it is usable. `read` turns one provider message into our events. */
function openSocket(name: string, url: string, headers: Record<string, string>, goodbye: string, events: SttEvents,
  read: (message: Record<string, unknown>, fail: (error: Error) => void) => void): Promise<SttStream> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { headers, handshakeTimeout: CONNECT_TIMEOUT_MS });
    let open = false;
    let finished = false;
    const fail = (error: Error) => {
      if (finished) return;
      finished = true;
      socket.terminate();
      if (open) events.onLost(error);
      else reject(error);
    };
    socket.on("open", () => {
      open = true;
      resolve({
        send: (pcm) => { if (socket.readyState === WebSocket.OPEN) socket.send(pcm); },
        close: () => {
          finished = true;
          if (socket.readyState === WebSocket.OPEN) socket.send(goodbye);
          socket.close();
        },
      });
    });
    socket.on("message", (data, isBinary) => {
      if (!isBinary && !finished) read(JSON.parse(String(data)) as Record<string, unknown>, fail);
    });
    socket.on("error", (error) => fail(new Error(`${name}: ${error.message}`)));
    socket.on("close", (code, reason) => fail(new Error(`${name} closed the connection (${code} ${String(reason)})`)));
  });
}

/** Flux decides from the words and the voice whether a turn is over, not only from silence. */
function openDeepgram(events: SttEvents): Promise<SttStream> {
  const query = new URLSearchParams({
    model: "flux-general-multi", encoding: "linear16", sample_rate: "16000", eot_threshold: "0.7", eot_timeout_ms: "3000",
  });
  for (const hint of ["en", "hi"]) query.append("language_hint", hint);
  return openSocket("Deepgram", `wss://api.in.deepgram.com/v2/listen?${query}`, { Authorization: `Token ${config.deepgramKey}` },
    JSON.stringify({ type: "CloseStream" }), events, (message, fail) => {
      if (message.type === "Error") return fail(new Error(`Deepgram: ${message.description ?? message.code}`));
      const text = typeof message.transcript === "string" ? message.transcript.trim() : "";
      if (message.type !== "TurnInfo" || !text) return;
      if (message.event === "StartOfTurn") events.onSpeechStart();
      if (message.event === "EndOfTurn") events.onFinal(text);
      else events.onPartial(text);
    });
}

function openSarvam(events: SttEvents): Promise<SttStream> {
  const query = new URLSearchParams({
    model: "saaras:v4", language_code: "auto", mode: "codemix", stream_type: "fast", endpointing: "vad",
    encoding: "linear16", sample_rate: "16000", threshold: "0.5", silence_duration_ms: String(config.endOfTurnMs), min_speech_duration_ms: "120",
  });
  return openSocket("Sarvam", `wss://api.sarvam.ai/speech-to-text-realtime/ws?${query}`, { "Api-Subscription-Key": config.sarvamKey },
    JSON.stringify({ event: "end" }), events, (message, fail) => {
      if (message.event === "error" && message.is_fatal) return fail(new Error(`Sarvam: ${message.message}`));
      if (message.event === "vad.speech_start") events.onSpeechStart();
      if (message.event === "vad.speech_end") events.onSpeechEnd();
      const text = typeof message.text === "string" ? message.text.trim() : "";
      if (!text) return;
      if (message.event === "transcript.partial") events.onPartial(text);
      if (message.event === "transcript.final") events.onFinal(text);
    });
}

function providers(): EarProvider[] {
  const deepgram = { name: "Deepgram", key: config.deepgramKey, open: openDeepgram };
  const sarvam = { name: "Sarvam", key: config.sarvamKey, open: openSarvam };
  return (config.sttFirst === "sarvam" ? [sarvam, deepgram] : [deepgram, sarvam]).filter((p) => p.key);
}

/** Tries each provider in order. One that has just failed goes last, but is still tried: it may be the only one. */
export async function openStt(events: SttEvents, failed?: string, chain = providers()): Promise<SttStream & { provider: string }> {
  let lastError: unknown = new Error("No speech recognition key is configured");
  for (const provider of [...chain.filter((p) => p.name !== failed), ...chain.filter((p) => p.name === failed)]) {
    try {
      return { ...(await provider.open(events)), provider: provider.name };
    } catch (error) {
      console.warn(`[stt] ${provider.name} did not connect:`, error instanceof Error ? error.message : error);
      lastError = error;
    }
  }
  throw lastError;
}
