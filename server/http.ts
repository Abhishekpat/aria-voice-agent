// The small HTTP API and the built web pages.
import { createReadStream, existsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import type { CallServer } from "./calls.ts";
import { cleanSettings, config, DEFAULT_SETTINGS, missingKeys, VOICES } from "./config.ts";
import type { Database } from "./db.ts";
import type { AppConfig, CallListItem } from "./protocol.ts";
import { speakOnce, TTS_SAMPLE_RATE } from "./voice/tts.ts";

const WEB_ROOT = join(import.meta.dirname, "..", "dist", "web");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json",
};
const PREVIEW_TEXT = "Hi, मैं Aria हूँ, Aura Skincare से। आपका order रास्ते में है, और आज शाम तक पहुँच जाएगा।";
const previews = new Map<string, Promise<Buffer>>();

const json = (response: ServerResponse, status: number, body: unknown) =>
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));

export async function handleHttp(request: IncomingMessage, response: ServerResponse, db: Database, calls: CallServer): Promise<void> {
  try {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname === "/healthz") return void response.writeHead(200).end("ok");
    if (url.pathname.startsWith("/api/")) await handleApi(request.method ?? "GET", url, response, db, calls);
    else serveFile(url.pathname, response);
  } catch (error) {
    console.error("[http]", request.url, error);
    if (!response.headersSent) json(response, 500, { error: "The server could not do that. Please try again." });
    else response.end();
  }
}

async function handleApi(method: string, url: URL, response: ServerResponse, db: Database, calls: CallServer): Promise<unknown> {
  const route = `${method} ${url.pathname}`;
  if (route === "GET /api/config") {
    const body: AppConfig = { voices: [...VOICES], defaults: DEFAULT_SETTINGS, maxCallMinutes: config.maxCallMinutes, missingKeys: missingKeys() };
    return json(response, 200, body);
  }
  if (route === "GET /api/orders") return json(response, 200, await db.listOrders());
  if (route === "POST /api/orders/reset") {
    await db.resetOrders();
    return json(response, 200, await db.listOrders());
  }
  if (route === "GET /api/calls") {
    const list: CallListItem[] = (await db.listCalls()).map(({ id, startedAt, endedAt, endReason, record, quality, overview }) =>
      ({ id, startedAt, endedAt, endReason, record, quality, overview }));
    return json(response, 200, list);
  }

  const call = url.pathname.match(/^\/api\/calls\/(CALL-\d+)(\/strip|\/score)?$/);
  if (call) {
    const [, id = "", part] = call;
    if (method === "GET" && !part) {
      const found = await db.getCall(id);
      return found ? json(response, 200, found) : json(response, 404, { error: `There is no call ${id}.` });
    }
    if (method === "GET" && part === "/strip") {
      const strip = await db.getStrip(id);
      if (!strip) return json(response, 404, { error: "This call has no voice strip." });
      return response.writeHead(200, { "Content-Type": "application/octet-stream" }).end(strip);
    }
    if (method === "POST" && part === "/score") {
      const quality = await calls.scoreAgain(id);
      return quality ? json(response, 200, quality) : json(response, 404, { error: `There is no finished call ${id}.` });
    }
  }

  const preview = url.pathname.match(/^\/api\/voices\/(\w+)\/preview$/);
  if (method === "GET" && preview) {
    if (missingKeys().length > 0) return json(response, 503, { error: `The server is missing ${missingKeys().join(", ")}.` });
    if (!VOICES.some((voice) => voice.id === preview[1])) return json(response, 404, { error: "There is no such voice." });
    const { voice, speed } = cleanSettings({ voice: preview[1], speed: url.searchParams.get("speed") ?? 1 });
    try {
      return response.writeHead(200, { "Content-Type": "audio/wav", "Cache-Control": "public, max-age=86400" }).end(await getPreview(voice, speed));
    } catch (error) {
      console.error("[preview]", error);
      return json(response, 502, { error: "The voice service did not answer. Please try the preview again." });
    }
  }
  return json(response, 404, { error: "There is nothing at this address." });
}

/** Each voice and speed is made once and kept, so replaying a preview costs no credits. */
function getPreview(voice: string, speed: number): Promise<Buffer> {
  const key = `${voice}@${speed}`;
  let preview = previews.get(key);
  if (!preview) {
    preview = speakOnce(PREVIEW_TEXT, { voice, speed, languageCode: "hi-IN" }).then(toWav);
    previews.set(key, preview);
    preview.catch(() => previews.delete(key));
  }
  return preview;
}

function toWav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(TTS_SAMPLE_RATE, 24);
  header.writeUInt32LE(TTS_SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function serveFile(path: string, response: ServerResponse): void {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return void response.writeHead(400).end();
  }
  const wanted = normalize(join(WEB_ROOT, decoded));
  const inside = wanted === WEB_ROOT || wanted.startsWith(WEB_ROOT + sep);
  if (!inside) return void response.writeHead(404).end();
  const file = existsSync(wanted) && statSync(wanted).isFile() ? wanted : join(WEB_ROOT, "index.html");
  if (!existsSync(file)) return void response.writeHead(503).end("The web pages are not built yet. Run: npm run build");
  // Vite puts a hash in asset names, so those can be kept for ever. The page itself cannot.
  const cache = path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
  response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": cache });
  createReadStream(file).pipe(response);
}
