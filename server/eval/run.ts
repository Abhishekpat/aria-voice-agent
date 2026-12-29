// `npm run eval` plays every scenario against the real model. `npm run eval -- cancel` runs matching ones.
// Only hearing and speaking are faked, so this tests the prompt, the model and the tools together, cheaply.
import { DEFAULT_SETTINGS, config } from "../config.ts";
import { MemoryOrders } from "../test/helpers.ts";
import { CODE_CHECKS } from "../review/code-checks.ts";
import { romanHindiIn } from "../voice/language.ts";
import { streamChat } from "../voice/llm.ts";
import { CallSession } from "../voice/session.ts";
import type { SttEvents } from "../voice/stt.ts";
import { SCENARIOS, type Outcome, type Scenario } from "./scenarios.ts";

/** Leaves room for one sentence more than asked for, not for a speech. */
const LONGEST_REPLY_WORDS = { Short: 50, Detailed: 90 };
const AT_ONCE = 5;
const REPLY_LIMIT_MS = 60_000;
/** Sarvam refuses more than 60 requests a minute, and a refused request says nothing about Aria. */
const BETWEEN_REQUESTS_MS = 1200;
let nextRequestAt = 0;

/** Waits for this request's place in the line, and returns how long that took. */
async function waitForPlace(): Promise<number> {
  const wait = Math.max(0, nextRequestAt - Date.now());
  nextRequestAt = Date.now() + wait + BETWEEN_REQUESTS_MS;
  await new Promise((resolve) => setTimeout(resolve, wait));
  return wait;
}

if (!config.sarvamKey && !config.geminiKey) {
  console.error("Add SARVAM_API_KEY or GEMINI_API_KEY to .env first.");
  process.exit(1);
}

interface Played { outcome: Outcome; firstWordMs: number[]; notices: string[]; everywhere: Record<string, boolean>; tools: string }

async function play(scenario: Scenario): Promise<Played> {
  const orders = new MemoryOrders();
  const store = Object.assign(orders, { listOrders: async () => [...orders.orders.values()], saveCall: async () => true });
  const firstWordMs: number[] = [];
  const notices: string[] = [];
  let endReason: string | null = null;
  let ear!: SttEvents;
  let replyDone = () => {};
  let askedAt = 0;

  const session: CallSession = new CallSession("CALL-0000", { ...DEFAULT_SETTINGS, ...scenario.settings }, {
    store, silenceMs: 600_000, sendAudio() {}, onEnded() {},
    async *chat(request) {
      askedAt += await waitForPlace(); // the wait is not Aria's, so it does not count as her response time
      yield* streamChat(request);
    },
    openStt: async (events) => { ear = events; return { provider: "script", send() {}, close() {} }; },
    voice: {
      prepare() {}, close() {},
      speak: (_style, events) => {
        let first = true;
        let cancelled = false;
        return {
          say() {
            if (first && askedAt) firstWordMs.push(Date.now() - askedAt);
            first = false;
          },
          finish() { setTimeout(() => { if (!cancelled) events.onDone(); }, 0); },
          cancel() { cancelled = true; },
        };
      },
    },
    send(message) {
      if (message.type === "notice") notices.push(message.message);
      if (message.type === "call_ended") { endReason = message.reason; replyDone(); }
      if (message.type === "reply_end") {
        session.onMessage({ type: "playback_started", replyId: message.replyId });
        session.onMessage({ type: "playback_ended", replyId: message.replyId, playedMs: 0 });
        replyDone();
      }
    },
  });

  const nextReply = () => new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no reply in time")), REPLY_LIMIT_MS);
    replyDone = () => { clearTimeout(timer); resolve(); };
  });
  const greeting = nextReply();
  await session.start("key");
  await greeting;
  for (const line of scenario.customer) {
    if (endReason) break;
    const reply = nextReply();
    askedAt = Date.now();
    ear.onFinal(line);
    await reply;
    await new Promise((resolve) => setTimeout(resolve, 20)); // Let the call close itself if that was the last word.
  }
  const { transcript, state } = session.snapshot();
  const aria = transcript.filter((l) => l.role === "aria").slice(1).map((l) => l.text);
  const outcome: Outcome = {
    codes: state.events.map((e) => e.code), orderStatus: (id) => orders.orders.get(id)?.status,
    said: aria.join("\n"), last: aria.at(-1) ?? "", endReason,
  };
  // These must hold in every call, whatever it was about.
  const scored = { transcript, events: state.events, customInstructions: session.allInstructions(), orders: await store.listOrders() };
  const everywhere: Record<string, boolean> = {
    "Hindi is in Devanagari": aria.every((text) => romanHindiIn(text).length < 2),
    "replies are short": aria.every((text) => text.split(/\s+/).length <= LONGEST_REPLY_WORDS[scenario.settings?.replyLength ?? "Short"]),
  };
  for (const check of CODE_CHECKS) for (const f of check.run(scored) ?? []) everywhere[`${check.id}: "${f.quote}"`] = false;
  await session.end("CUSTOMER");
  const tools = state.events.map((e) => `${e.code} ${JSON.stringify(e.args)}`).join("\n             ");
  return { outcome, firstWordMs, notices, everywhere, tools };
}

const wanted = process.argv[2]?.toLowerCase() ?? "";
const queue = SCENARIOS.filter((s) => s.name.toLowerCase().includes(wanted));
const total = queue.length;
const times: number[] = [];
let passed = 0;

await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let scenario = queue.shift(); scenario; scenario = queue.shift()) {
    try {
      const { outcome, firstWordMs, notices, everywhere, tools } = await play(scenario);
      times.push(...firstWordMs);
      const missed = Object.entries({ ...scenario.expect(outcome), ...everywhere }).filter(([, held]) => !held).map(([name]) => name);
      if (missed.length === 0) passed++;
      console.log(`${missed.length === 0 ? "PASS" : "FAIL"}  ${scenario.name}${missed.length > 0 ? `  <- ${missed.join("; ")}` : ""}
      tools: ${tools || "none"}\n      aria:  ${outcome.said.replaceAll("\n", "\n             ")}${notices.length > 0 ? `\n      note:  ${notices.join(" ")}` : ""}`);
    } catch (error) {
      console.log(`FAIL  ${scenario.name}  <- ${error instanceof Error ? error.message : error}`);
    }
  }
}));

times.sort((a, b) => a - b);
console.log(`\n${passed} of ${total} passed. First words after ${times[Math.floor(times.length / 2)] ?? "?"} ms (median), ${times[Math.floor(times.length * 0.95)] ?? "?"} ms (95th percentile).`);
process.exit(passed === total ? 0 : 1);
