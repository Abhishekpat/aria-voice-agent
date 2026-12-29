// Turns each /ws connection into a call, and writes the record and score when it ends.
// If a connection drops, the call waits a little for the browser to come back on a new one.
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { waitUntil } from "@vercel/functions";
import { WebSocketServer, type WebSocket } from "ws";
import { cleanSettings, config, missingKeys } from "./config.ts";
import type { Database } from "./db.ts";
import type { QualityReport, VoiceSettings } from "./domain/types.ts";
import type { ClientMessage, ErrorCode, ServerMessage } from "./protocol.ts";
import { writeRecord } from "./review/record.ts";
import { scoreCall } from "./review/score.ts";
import { streamChat } from "./voice/llm.ts";
import { CallSession, type CallDeps, type DroppedCall } from "./voice/session.ts";
import { openStt } from "./voice/stt.ts";
import { Voice } from "./voice/tts.ts";

const ALIVE_MS = 500;
const STRIP_WAIT_MS = 5000;
const STRIP_BYTES_PER_COLUMN = 28;
const OVERVIEW_BYTES = 240;

/** Only our own page may open calls, so another site cannot spend the credits. */
function isOurPage(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  // "null" and other odd values are legal in this header, and must not crash the server.
  const page = URL.parse(origin);
  return page !== null && (page.host === host || page.hostname === "localhost");
}

/** The paid services a call uses, and two time limits. Tests pass in their own. */
const LIVE_SERVICES = {
  chat: streamChat, openStt, createVoice: (): CallDeps["voice"] => new Voice(), missingKeys,
  /** The browser answers every ping by itself, so this much silence means the line is dead. */
  deadMs: 6000,
  /** How long a dropped call waits for the browser to come back. */
  returnMs: 20_000,
};

export class CallServer {
  /** Running calls, by the secret key their browser holds. Call numbers are easy to guess, keys are not. */
  private readonly live = new Map<string, CallSession>();
  /** Calls whose connection dropped, waiting for the browser to come back. */
  private readonly dropped = new Set<CallSession>();
  /** Records, scores and strips being written right now. A restart waits for them. */
  private readonly saving = new Set<Promise<void>>();
  private readonly strips = new Map<string, Buffer>();
  private readonly db: Database;
  private readonly services: typeof LIVE_SERVICES;

  constructor(db: Database, services = LIVE_SERVICES) {
    this.db = db;
    this.services = services;
  }

  attach(server: Server): void {
    const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
    server.on("upgrade", (request, socket, head) => {
      if (request.url !== "/ws" || !isOurPage(request.headers.origin, request.headers.host)) return socket.destroy();
      sockets.handleUpgrade(request, socket, head, (ws) => this.accept(ws));
    });
  }

  private accept(socket: WebSocket): void {
    let session: CallSession | null = null;
    let starting = false;
    let finishedId: string | null = null;
    const send = (message: ServerMessage) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message)); };
    const refuse = (code: ErrorCode, message: string) => { send({ type: "error", code, message }); socket.close(); };
    let lastHeard = Date.now();
    const heartbeat = setInterval(() => {
      if (Date.now() - lastHeard > this.services.deadMs) return socket.terminate(); // "close" follows
      socket.ping();
      send({ type: "alive" });
    }, ALIVE_MS);
    // Vercel may pause the server once the caller is gone. This asks it to wait. Elsewhere it does nothing.
    const done = Promise.withResolvers<void>();
    waitUntil(done.promise);

    const createSession = (id: string, key: string, settings: VoiceSettings, dropped?: DroppedCall): CallSession => {
      const created = new CallSession(id, settings, {
        store: this.db, chat: this.services.chat, openStt: this.services.openStt, voice: this.services.createVoice(), send,
        sendAudio: (frame) => { if (socket.readyState === socket.OPEN) socket.send(frame); },
        onEnded: () => {
          this.release(created);
          finishedId = id;
          setTimeout(() => socket.close(), STRIP_WAIT_MS);
          this.track(this.review(id, created));
        },
      }, dropped);
      this.live.set(key, created);
      return created;
    };

    const start = async (message: Extract<ClientMessage, { type: "start" }>) => {
      const missing = this.services.missingKeys();
      if (missing.length > 0) return refuse("NOT_CONFIGURED", `The server is missing ${missing.join(", ")}.`);
      if (this.live.size >= config.maxLiveCalls) return refuse("BUSY", "All of Aria's lines are busy. Please try again in a minute.");
      const key = randomUUID();
      session = createSession(await this.db.startCall(key), key, cleanSettings(message.settings));
      if (socket.readyState !== socket.OPEN) return session.end("DISCONNECTED");
      await session.start(key);
    };

    const resume = async ({ callId, key, settings, end }: Extract<ClientMessage, { type: "resume" }>) => {
      // This server may still be holding the old connection without knowing that it is dead.
      await this.live.get(key)?.pause();
      const dropped = await this.db.takeOver(callId, key);
      if (!dropped) return refuse("CALL_OVER", "The call had already ended.");
      console.log(`[call ${callId}] goes on over connection ${dropped.connection}`);
      session = createSession(callId, key, cleanSettings(settings), dropped);
      if (socket.readyState !== socket.OPEN) return this.waitForReturn(session);
      if (end) return session.end("CUSTOMER");
      await session.start(key);
    };

    socket.on("pong", () => { lastHeard = Date.now(); });
    socket.on("message", (data, isBinary) => {
      lastHeard = Date.now();
      if (isBinary) return session?.onAudio(data as Buffer);
      let message: ClientMessage;
      try {
        message = JSON.parse(String(data)) as ClientMessage;
      } catch {
        return refuse("BAD_MESSAGE", "The page sent something the server could not read. Refresh and try again.");
      }
      if ((message.type === "start" || message.type === "resume") && !starting) {
        starting = true;
        (message.type === "start" ? start(message) : resume(message)).catch((error: unknown) => {
          console.error("[call] could not start:", error);
          if (session) this.release(session);
          refuse("SERVER_ERROR", "The call could not start. Please try again.");
        });
      } else if (message.type === "strip" && finishedId) {
        this.track(this.saveStrip(finishedId, message.strip, message.overview));
      } else {
        session?.onMessage(message);
      }
    });
    socket.on("error", (error) => console.warn("[ws]", error.message));
    socket.on("close", () => {
      clearInterval(heartbeat);
      void Promise.resolve(session && this.waitForReturn(session)).then(() => Promise.all(this.saving)).finally(done.resolve);
    });
  }

  /** The connection closed. Unless the call is over, keep it for a while in case the browser comes back. */
  private async waitForReturn(session: CallSession): Promise<void> {
    this.release(session);
    if (session.isOver) return;
    await session.pause();
    if (session.isOver) return;
    this.dropped.add(session);
    await sleep(this.services.returnMs, undefined, { ref: false });
    this.dropped.delete(session);
    await session.giveUp();
  }

  /** Frees the line, unless a newer connection of the same call is already using it. */
  private release(session: CallSession): void {
    for (const [key, live] of this.live) if (live === session) this.live.delete(key);
  }

  private track(work: Promise<void>): void {
    this.saving.add(work);
    void work.finally(() => this.saving.delete(work));
  }

  /** Runs after the customer has hung up, so it never slows a call down. */
  private async review(id: string, session: CallSession): Promise<void> {
    try {
      const finished = session.snapshot();
      const [record, quality] = await Promise.all([
        writeRecord(id, finished),
        scoreCall({
          transcript: finished.transcript, events: finished.state.events,
          customInstructions: session.allInstructions(), orders: await this.db.listOrders(),
        }),
      ]);
      await this.db.updateCall(id, { record, quality, customInstructions: session.allInstructions() });
    } catch (error) {
      console.error(`[review ${id}]`, error);
    }
  }

  async scoreAgain(id: string): Promise<QualityReport | null> {
    const call = await this.db.getCall(id);
    if (!call?.endedAt) return null;
    const quality = await scoreCall({
      transcript: call.transcript, events: call.events, customInstructions: call.customInstructions, orders: await this.db.listOrders(),
    });
    await this.db.updateCall(id, { quality });
    return quality;
  }

  private async saveStrip(id: string, strip: string, overview: string): Promise<void> {
    const longest = config.maxCallMinutes * 60 * 10 * STRIP_BYTES_PER_COLUMN * 1.2;
    const bytes = Buffer.from(String(strip), "base64");
    if (bytes.length === 0 || bytes.length > longest || Buffer.from(String(overview), "base64").length !== OVERVIEW_BYTES) return;
    try {
      await this.db.saveStrip(id, bytes);
      await this.db.updateCall(id, { overview });
    } catch (error) {
      console.error(`[strip ${id}]`, error);
    }
  }

  async stop(): Promise<void> {
    await Promise.all([...this.live.values()].map((session) => session.end("DISCONNECTED")));
    await Promise.all([...this.dropped].map((session) => session.giveUp()));
    await Promise.all(this.saving);
  }
}
