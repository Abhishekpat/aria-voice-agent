# Aria, a voice agent for Aura Skincare

**Live app: https://aria-voice-agent-eosin.vercel.app** (open it in Chrome, no login needed)

Aria answers customer calls in the browser, in English, Hindi and Hinglish. She looks up orders, cancels them when the rules allow it, and hands the call to a person when she should. A manager can change how she speaks during a call, and every finished call is saved, summarised and scored.

![A live call: the sample orders, Aria as a drop of serum, the transcript with response times, and the control panel](docs/live-call.png)

Aria is drawn as a drop of serum. It moves with both voices, comes apart while she thinks, and the colour behind it shows whose turn it is.

## Try it

Press **Start call**, allow the microphone, and say one of these. The order list on the page shows every ID and its four phone digits.

| Say | What should happen |
|---|---|
| "Where is my order? ORD-101, 4321." | She verifies you, then gives the courier and time |
| "मुझे ORD-103 cancel करना है, 1177." then "हाँ, कर दो." | She asks first, cancels, and the order changes on screen |
| "Cancel ORD-105, 7345." | She refuses, because it has shipped, and says you can refuse it at the door |
| "मेरी toner की bottle टूटी हुई आई है, ORD-106, 2468." | She hands the call to a person, with a summary |
| Talk over her | She stops, and remembers only the part you heard |

Then open **Quality** to see the call marked line by line. **Reset demo data** restores the orders.

## Run it yourself

You need Node 22.18 or newer and a [Sarvam](https://dashboard.sarvam.ai) API key.

```bash
npm ci
cp .env.example .env    # then add SARVAM_API_KEY
npm run build
npm start               # http://localhost:8080
```

The other keys in `.env.example` are optional. Deepgram and Gemini add a second provider for hearing and thinking. Without `DATABASE_URL`, calls are stored in an embedded database in `.data/`.

| Command | What it checks |
|---|---|
| `npm test` | Rules, call flow, scoring and storage, with no API keys needed |
| `npm run eval` | 36 scripted customers against the real language model |
| `npm run eval:voice` | Four full calls with real audio, against a running server. `TARGET=https://...` tests a hosted one |

### Put it online

The live app runs on Vercel in Mumbai, close to the speech services, with a Neon Postgres database in Singapore. Set `SARVAM_API_KEY` and `DATABASE_URL` in the Vercel project, then run `vercel deploy --prod`. The same server runs on both: [server/index.ts](server/index.ts) starts it on a laptop and [api/server.ts](api/server.ts) starts it on Vercel.

## How it works

```mermaid
flowchart LR
  B["Browser<br/>microphone, speaker, control panel"]
  subgraph S["Our server"]
    C["Call session<br/>whose turn it is, interruptions"]
    T["Tools<br/>the rules, in code"]
    Q["After the call<br/>record and quality score"]
  end
  D[("Postgres<br/>orders and calls")]
  B <-->|one WebSocket| C
  C <-->|audio, text| H["Speech to text"]
  C <-->|prompt, tool calls| L["Language model"]
  C <-->|text, audio| V["Text to speech"]
  C <--> T
  T <--> D
  C --> Q
  Q --> D
```

- **The model asks and the code decides.** `cancel_order` works only if the caller is verified for that order, the order is still Processing, and the customer's very next words were a clear yes. No prompt can get around that. See [server/domain/tools.ts](server/domain/tools.ts).
- **The instructions are rebuilt for every reply,** so a change of tone, language, length or speed applies from the next one. See [server/voice/prompt.ts](server/voice/prompt.ts).
- **Short pauses are not the end of a turn.** If you stop after "last four digits are double one", she waits for the rest. See [server/voice/turn.ts](server/voice/turn.ts).
- **API keys stay on the server.** The browser talks only to our server.

## Option C: call quality score

This is for the support manager. Checking calls by hand means listening to a few and hoping they are typical. Here every call is marked out of 100 as soon as it ends, and the worst calls are listed first. Each lost mark points to the exact words and says what Aria should have said, so the manager knows whether to fix the agent or the policy.

Five checks are done by code, such as "verified the caller before sharing order details". Four need judgement and are done by AI, and those count only if the words the AI quotes really are in that line of the transcript. A serious mistake, such as cancelling without a yes, caps the score at 40.

## Measured results

Measured on 29 and 30 December 2026, with a synthetic voice as the customer. Response time runs from the customer's last sound to Aria's first.

| | Result |
|---|---|
| Response time on the live app, four calls at once | 0.79 s median, 1.67 s slowest, over 10 replies |
| Response time on a laptop, same test | 1.08 s median, 1.60 s slowest, over 10 replies |
| The slowest kind of reply: finding an order and starting to cancel it in one go | 1.2 to 1.4 s on the live app. On the laptop 1.4 to 1.7 s, and 2.1 s once |
| Scripted customers handled as expected | 35 of 36 in the latest run. The miss was a correct answer that ran too long |
| Pauses of 500 to 900 ms while giving an order ID and digits | All 4 test calls heard the numbers correctly |

## What is missing

- **The voice has no second provider.** A failed connection is retried once, then the call ends with a clear message.
- **The backup providers have not been tried with real keys.** The switch-over has only been tested with simulated failures.
- **Most testing used synthetic voices.** Strong accents, noisy streets and loud laptop speakers need more real calls.
- **Four calls at a time on each server.** This protects the credit behind a public link. The next caller is told the lines are busy.
- **Online calls end after four minutes.** The free host closes every connection at five, so Aria says goodbye and saves the record before that. On a laptop the limit is eight.
- **The host's support for live connections is still in public beta.** The same code also runs on any host that keeps a Node server running.
- **Anyone with the link can read the call history,** because the brief asked for no login. A real deployment would need one.
