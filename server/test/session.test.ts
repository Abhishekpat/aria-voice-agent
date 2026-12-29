import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { DEFAULT_SETTINGS } from "../config.ts";
import type { CallBody } from "../db.ts";
import type { VoiceSettings } from "../domain/types.ts";
import type { ServerMessage } from "../protocol.ts";
import type { ChatEvent, ChatMessage } from "../voice/llm.ts";
import { CallSession, type CallDeps, type DroppedCall, type ResumeData } from "../voice/session.ts";
import type { SttEvents } from "../voice/stt.ts";
import type { ReplyEvents, VoiceStyle } from "../voice/tts.ts";
import { MemoryOrders } from "./helpers.ts";

type Answer = ChatEvent[] | ((messages: ChatMessage[]) => ChatEvent[] | Promise<ChatEvent[]>);
const says = (text: string): ChatEvent[] => [{ type: "text", text }];
const calls = (name: string, args: object): ChatEvent[] =>
  [{ type: "tool_calls", calls: [{ id: `c${Math.random()}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }];

class Store extends MemoryOrders {
  saved: CallBody[] = [];
  /** What the database holds for the next connection. */
  resume: ResumeData | null = null;
  async listOrders() { return [...this.orders.values()]; }
  async saveCall(_id: string, _connection: number, body: CallBody, resume: ResumeData | null) {
    this.saved.push(structuredClone(body));
    this.resume = structuredClone(resume);
    return true;
  }
  dropped(): DroppedCall { return { connection: 2, body: this.saved.at(-1)!, resume: this.resume! }; }
}

/** A call with a fake ear, brain and mouth. `answers` are the model's replies in order. */
async function startCall(answers: Answer[], options: { settings?: Partial<VoiceSettings>; silenceMs?: number; hearsGreeting?: boolean; after?: Store } = {}) {
  const sent: ServerMessage[] = [];
  const requests: ChatMessage[][] = [];
  const styles: VoiceStyle[] = [];
  const spoken: string[] = [];
  const audio: Buffer[] = [];
  const store = options.after ?? new Store();
  let ear!: SttEvents;
  let endedId = "";
  const deps: CallDeps = {
    store, silenceMs: options.silenceMs ?? 60_000,
    openStt: async (events) => { ear = events; return { provider: "Fake", send() {}, close() {} }; },
    async *chat({ messages, signal }) {
      requests.push(structuredClone(messages));
      const next = answers.shift() ?? says("Okay.");
      const events = typeof next === "function" ? await next(messages) : next;
      signal?.throwIfAborted();
      yield* events;
    },
    voice: {
      prepare() {}, close() {},
      speak(style: VoiceStyle, events: ReplyEvents) {
        styles.push(style);
        let cancelled = false;
        return {
          say(text: string) { spoken.push(text); queueMicrotask(() => { if (!cancelled) events.onAudio(Buffer.alloc(48_000)); }); },
          finish() { queueMicrotask(() => { if (!cancelled) events.onDone(); }); },
          cancel() { cancelled = true; },
        };
      },
    },
    send: (message) => { sent.push(structuredClone(message)); },
    sendAudio: (frame) => { audio.push(frame); }, onEnded: (id) => { endedId = id; },
  };
  const session = new CallSession("CALL-0001", { ...DEFAULT_SETTINGS, ...options.settings }, deps, options.after?.dropped());
  const currentReply = () => sent.findLast((m) => m.type === "reply_start")!.replyId;
  const call = {
    session, sent, requests, styles, spoken, audio, store,
    ended: () => endedId,
    lines: () => session.snapshot().transcript.map((l) => `${l.role}: ${l.text}`),
    hear(text: string) { ear.onFinal(text); return sleep(5); },
    partial(text: string) { ear.onPartial(text); return sleep(5); },
    voiceSensed() { ear.onSpeechStart(); return sleep(5); },
    voiceStops() { ear.onSpeechEnd(); return sleep(5); },
    loseEar() { ear.onLost(new Error("dropped")); return sleep(5); },
    starts() { session.onMessage({ type: "playback_started", replyId: currentReply() }); return sleep(1); },
    finishes() { session.onMessage({ type: "playback_ended", replyId: currentReply(), playedMs: 1 }); return sleep(5); },
    async plays() { await call.starts(); await call.finishes(); },
  };
  await session.start("key");
  await sleep(5);
  if (options.hearsGreeting !== false) await call.plays();
  return call;
}
const finish = (call: Awaited<ReturnType<typeof startCall>>) => call.session.end("CUSTOMER");

test("a full cancellation by voice", async () => {
  const call = await startCall([
    calls("get_order_details", { order_id: "ek sau teen", phone_last4: "1177" }),
    calls("cancel_order", { order_id: "ORD-103" }), says("Shall I cancel ORD-103?"),
    calls("cancel_order", { order_id: "ORD-103" }), says("Done, ORD-103 is cancelled."),
  ]);
  await call.hear("order ek sau teen cancel karna hai, 1177");
  await call.plays();
  assert.equal(call.store.orders.get("ORD-103")!.status, "Processing");
  await call.hear("haan kar do");
  await call.plays();
  assert.equal(call.store.orders.get("ORD-103")!.status, "Cancelled");
  assert.ok(call.sent.some((m) => m.type === "orders" && m.orders.find((o) => o.id === "ORD-103")?.status === "Cancelled"));
  assert.ok(call.spoken.includes("Done, O R D 1 0 3 is cancelled."), "codes are spelled out for the voice only");
  assert.equal(call.lines().at(-1), "aria: Done, ORD-103 is cancelled.");
  await finish(call);
  assert.equal(call.ended(), "CALL-0001");
});

test("talking over Aria stops her and keeps only what was heard", async () => {
  const call = await startCall([says("Shipping is free on orders of four ninety nine and above, and takes three to five days."), says("Sure.")]);
  await call.hear("shipping?");
  await call.starts();
  await call.partial("wait one second");
  assert.ok(call.sent.some((m) => m.type === "interrupt"));
  const line = call.session.snapshot().transcript.at(-1)!;
  assert.equal(line.interrupted, true);
  assert.ok(line.text.length < 40);
  await call.hear("wait one second, what about returns");
  assert.match(String(call.requests.at(-1)!.at(-2)!.content), /…$/);
  await finish(call);
});

test("a sensed voice lowers Aria at once, and one stop word cuts her off", async () => {
  for (const word of ["wait", "रुकिए", "Excuse"]) {
    const call = await startCall([says("Returns are accepted within 7 days of delivery.")]);
    await call.voiceSensed();
    assert.ok(!call.sent.some((m) => m.type === "duck"), "nothing to lower while she is silent");
    await call.hear("returns?");
    await call.starts();
    await call.voiceSensed();
    assert.ok(call.sent.some((m) => m.type === "duck" && m.on));
    assert.ok(!call.sent.some((m) => m.type === "interrupt"), "a sound alone does not stop her");
    await call.partial(word);
    assert.ok(call.sent.some((m) => m.type === "interrupt"), word);
    await finish(call);
  }
});

test("noise, 'hmm' and her own echo do not stop Aria", async () => {
  const call = await startCall([says("Returns are accepted within 7 days of delivery.")]);
  await call.hear("returns?");
  await call.starts();
  for (const sound of ["hmm", "haan ji", "okay", "uh", "the", "accepted within 7 days"]) await call.partial(sound);
  await call.hear("hmm");
  assert.equal(call.sent.filter((m) => m.type === "interrupt").length, 0);
  assert.equal(call.requests.length, 1);
  await finish(call);
});

test("a 'haan' said just before her question ends still counts as the answer", async () => {
  const call = await startCall([says("Would you like that?"), says("Great.")]);
  await call.hear("tell me about a person");
  await call.starts();
  await call.hear("haan");
  await call.finishes();
  assert.equal(call.lines().at(-1), "customer: haan");
  assert.equal(call.requests.length, 2);
  await finish(call);
});

test("a pause in the middle of a sentence is one turn, not two", async () => {
  const call = await startCall([says("Never heard."), says("Thanks.")]);
  await call.hear("my order is delayed.");
  await call.hear("and the digits are 1177");
  assert.equal(call.lines().at(-1), "customer: my order is delayed and the digits are 1177");
  assert.equal(call.session.snapshot().state.customerTurn, 1);
  assert.doesNotMatch(JSON.stringify(call.requests.at(-1)), /Never heard/);
  await finish(call);
});

test("Aria waits when the customer pauses between digits, and reads them as one number", async () => {
  const call = await startCall([says("And the last four digits?"), says("One moment.")]);
  const before = call.audio.length;
  for (const part of ["Where is my order number?", "One zero three.", "Last four digits are double one.", "Double seven."]) {
    assert.equal(call.audio.length, before, `must stay quiet before "${part}"`);
    await call.voiceSensed();
    await call.hear(part);
  }
  assert.ok(call.audio.length > before);
  const messages = call.requests.at(-1)!;
  assert.match(String(messages.at(-1)!.content), /ORD-103 Last four digits are 1177/);
  assert.equal(messages.filter((m) => m.role === "user").length, 1, "one turn, and the unheard reply is forgotten");
  assert.equal(call.lines().filter((l) => l.startsWith("customer")).length, 1);
  await finish(call);
});

test("a reply is kept back while more may follow, then plays if nothing does", async () => {
  const sensed = await startCall([async () => { await sleep(20); return says("Within 7 days."); }]);
  const orderOnly = await startCall([says("And the last four digits?")]);
  const heardBefore = [sensed.audio.length, orderOnly.audio.length];
  await Promise.all([sensed.hear("what is the return window?"), orderOnly.hear("Where is ORD-103?")]);
  await sensed.voiceSensed();
  await sleep(60);
  assert.deepEqual([sensed.audio.length, orderOnly.audio.length], heardBefore, "both kept back");
  await sleep(750);
  assert.equal(orderOnly.audio.length, heardBefore[1]! + 1, "plays once no digits followed");
  assert.equal(sensed.audio.length, heardBefore[0]);
  await sleep(1100);
  assert.equal(sensed.audio.length, heardBefore[0]! + 1, "plays once the sound turned out to be noise");
  assert.equal(sensed.sent.at(-1)!.type, "reply_end", "the end is announced after the sound");
  await Promise.all([finish(sensed), finish(orderOnly)]);
});

test("a late scrap of the last sentence does not keep a finished reply waiting", async () => {
  const call = await startCall([async () => { await sleep(20); return says("It is cancelled."); }]);
  const before = call.audio.length;
  await call.hear("haan, cancel kar do");
  await call.voiceSensed();
  await call.partial("do");
  await sleep(60);
  assert.equal(call.audio.length, before, "kept back while the customer may be talking");
  await call.voiceStops();
  await sleep(500);
  assert.equal(call.audio.length, before + 1, "plays soon after the sound ends, not 4 seconds later");
  await finish(call);
});

test("speaking while a tool runs keeps the model's memory in a valid order", async () => {
  const call = await startCall([calls("get_order_details", { order_id: "103", phone_last4: "1177" }), says("Here."), says("Here.")]);
  const slowGet = call.store.get.bind(call.store);
  call.store.get = async (id) => { await sleep(20); return slowGet(id); };
  await call.hear("order 103, 1177");
  await call.hear("hello are you there");
  await sleep(70);
  await call.plays();
  await call.hear("thanks a lot");
  for (const messages of call.requests) {
    messages.forEach((message, i) => {
      if (message.role === "assistant" && message.tool_calls) assert.equal(messages[i + 1]?.role, "tool");
      if (message.role === "tool") assert.ok(["assistant", "tool"].includes(messages[i - 1]!.role));
    });
  }
  await finish(call);
});

test("a yes does not count when the question was cut off before the order was named", async () => {
  const call = await startCall([
    calls("get_order_details", { order_id: "103", phone_last4: "1177" }), calls("cancel_order", { order_id: "103" }),
    says("Before I do this let me just check with you, shall I cancel ORD-103?"),
    calls("cancel_order", { order_id: "103" }), says("Shall I cancel ORD-103?"),
  ]);
  await call.hear("cancel 103, 1177");
  await call.starts();
  await call.partial("yes cancel it now");
  await call.hear("yes cancel it now");
  assert.equal(call.store.orders.get("ORD-103")!.status, "Processing");
  await finish(call);
});

test("speed and tone change from the next reply, and language follows the customer", async () => {
  const call = await startCall([says("One."), says("Two.")]);
  await call.hear("what is the return policy please");
  await call.plays();
  call.session.onMessage({ type: "settings", settings: { ...DEFAULT_SETTINGS, speed: 1.3, tone: "Formal" } });
  await call.hear("और shipping कितने दिन में होगी");
  assert.equal(call.styles.at(-2)!.speed, 1);
  assert.deepEqual([call.styles.at(-1)!.speed, call.styles.at(-1)!.languageCode], [1.3, "hi-IN"]);
  assert.match(String(call.requests[1]![0]!.content), /Formal: courteous/);
  assert.match(String(call.requests[1]![0]!.content), /Hinglish/);
  assert.ok(call.sent.some((m) => m.type === "settings_applied"));
  await finish(call);
});

test("silence: one check-in, then a polite goodbye", async () => {
  const call = await startCall([], { silenceMs: 15 });
  await sleep(25);
  await call.plays();
  await sleep(25);
  await call.plays();
  const aria = call.lines().filter((l) => l.startsWith("aria"));
  assert.equal(aria.filter((l) => /still there/.test(l)).length, 1);
  assert.match(aria.at(-1)!, /Goodbye/);
  assert.ok(call.sent.some((m) => m.type === "call_ended" && m.reason === "SILENCE"));
});

test("a handoff shows the card and ends the call after her goodbye", async () => {
  const call = await startCall([calls("transfer_to_human", { reason: "CUSTOMER_REQUEST", summary: "Wants a person" }), says("I'm connecting you to a person now.")]);
  await call.hear("I want to talk to a human");
  assert.ok(call.sent.some((m) => m.type === "handoff"));
  assert.ok(!call.sent.some((m) => m.type === "call_ended"), "she finishes her sentence first");
  await call.plays();
  assert.ok(call.sent.some((m) => m.type === "call_ended" && m.reason === "HANDOFF"));
});

test("failures are said out loud and shown, never a hang", async () => {
  const broken = () => { throw new Error("503"); };
  const original = console.error;
  console.error = () => {};
  try {
    const call = await startCall([broken, broken]);
    await call.hear("hello there friend");
    assert.match(call.spoken.at(-1)!, /technical problem/);
    await call.plays();
    await call.hear("hello again friend");
    assert.ok(call.sent.some((m) => m.type === "error" && m.code === "PROVIDER_DOWN"));
    assert.ok(call.sent.some((m) => m.type === "call_ended" && m.reason === "ERROR"));
  } finally {
    console.error = original;
  }
});

test("Aria hangs up only after the customer has wrapped up", async () => {
  const call = await startCall([says("Your order is on its way. Anything else I can help with? Bye!"), says("You're welcome, bye!")]);
  await call.hear("where is my parcel");
  await call.plays();
  assert.equal(call.lines().at(-1), "aria: Your order is on its way.");
  assert.ok(!call.sent.some((m) => m.type === "call_ended"));
  await call.hear("that's all, thank you");
  await call.plays();
  assert.ok(call.sent.some((m) => m.type === "call_ended" && m.reason === "ARIA"));
});

test("the saved call is the finished one", async () => {
  const call = await startCall([says("Hello.")]);
  await call.hear("hi there Aria");
  await call.plays();
  await finish(call);
  assert.equal(call.store.saved.at(-1)!.transcript.length, 3);
  assert.equal(call.store.saved.at(-1)!.endReason, "CUSTOMER");
});

test("the call goes on when speech recognition drops, but not for ever", async () => {
  const call = await startCall([says("Within 7 days.")]);
  await call.loseEar();
  await call.hear("what is the return window?");
  await call.plays();
  assert.equal(call.lines().at(-1), "aria: Within 7 days.");
  for (let i = 0; i < 3; i++) await call.loseEar();
  await sleep(20);
  assert.ok(call.sent.some((m) => m.type === "error" && m.code === "PROVIDER_DOWN"));
  assert.equal(call.ended(), "CALL-0001", "the call is still saved");
});

test("a dropped call goes on: she says sorry, answers the waiting question, and still knows the caller", async () => {
  const first = await startCall([
    calls("get_order_details", { order_id: "103", phone_last4: "1177" }), says("It is being packed."), says("Free from ₹499."),
  ]);
  await first.hear("where is order 103, 1177");
  await first.plays();
  await first.hear("and shipping");
  await first.session.pause(); // the line drops before the answer is heard
  assert.equal(first.ended(), "", "the call is not over");

  const second = await startCall([says("Free from ₹499."), calls("cancel_order", { order_id: "ORD-103" }), says("Shall I cancel ORD-103?")],
    { after: first.store, hearsGreeting: false });
  const back = second.sent.find((m) => m.type === "resumed");
  assert.deepEqual(back?.lines.map((l) => l.text).slice(1), ["where is order 103, 1177", "It is being packed.", "and shipping"]);
  await second.plays();
  assert.equal(second.lines().at(-1), "aria: Sorry, the line dropped for a moment. Free from ₹499.");
  assert.ok(second.sent.some((m) => m.type === "reply_start" && m.replyId > 10_000), "reply numbers never repeat");
  await second.hear("cancel it please");
  assert.equal(second.session.snapshot().state.events.at(-1)?.code, "CONFIRMATION_REQUIRED", "verified before the drop still counts");
  await finish(second);
});

test("a yes given after a dropped line does not cancel: she has to ask again", async () => {
  const first = await startCall([
    calls("get_order_details", { order_id: "103", phone_last4: "1177" }), calls("cancel_order", { order_id: "ORD-103" }), says("Shall I cancel ORD-103?"),
  ]);
  await first.hear("cancel 103, 1177");
  await first.plays();
  await first.session.pause();

  const second = await startCall([calls("cancel_order", { order_id: "ORD-103" }), says("Shall I cancel ORD-103?")], { after: first.store });
  assert.equal(second.lines().at(-1), "aria: Sorry, the line dropped for a moment. Please go on.");
  await second.hear("yes");
  assert.equal(second.store.orders.get("ORD-103")!.status, "Processing");
  assert.equal(second.session.snapshot().state.events.at(-1)?.code, "CONFIRMATION_REQUIRED");
  await finish(second);
});

test("a line that drops during the goodbye simply ends the call", async () => {
  const call = await startCall([calls("transfer_to_human", { reason: "CUSTOMER_REQUEST", summary: "Wants a person" }), says("I'm connecting you now.")]);
  await call.hear("I want a person");
  await call.starts();
  await call.session.pause();
  assert.equal(call.ended(), "CALL-0001");
  assert.equal(call.store.saved.at(-1)!.endReason, "HANDOFF");
});
