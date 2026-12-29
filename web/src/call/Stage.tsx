import type { AppConfig } from "../../../server/protocol.ts";
import { Drop, type Mood } from "../drop/Drop.tsx";
import { clock, seconds } from "../lib/format.ts";
import { Example } from "./Example.tsx";
import { EXAMPLES } from "./examples.ts";
import type { Phase } from "./session.ts";
import type { CallState } from "./state.ts";
import { useElapsed } from "./useElapsed.ts";

const TURN = {
  listening: { word: "Listening", hint: "Your turn. Speak normally." },
  thinking: { word: "Thinking", hint: "Aria is working out her reply." },
  speaking: { word: "Speaking", hint: "Talk over her any time. She will stop." },
} as const;

const WAITING: Record<Exclude<Phase, "idle" | "live">, { word: string; hint: string }> = {
  asking: { word: "One moment", hint: "Choose Allow when Chrome asks for your microphone." },
  connecting: { word: "Calling", hint: "Connecting you to Aria." },
  reconnecting: { word: "Reconnecting", hint: "The line dropped. Aria will go on from here." },
  ending: { word: "Goodbye", hint: "Saving the call." },
};

interface Props {
  call: CallState;
  config: AppConfig;
  /** The order chosen on the left. Its example is shown before a call. */
  orderId: string;
  onStart: () => void;
  onEnd: () => void;
}

/** Aria herself, whose turn it is, and the one button that starts and ends calls. */
export function Stage({ call, config, orderId, onStart, onEnd }: Props) {
  const { phase } = call;
  const mood: Mood = phase === "live" ? call.status : "ready";
  // After a call its transcript stays underneath, so the stage stays small and keeps the layout of a call.
  const small = phase !== "idle" || call.lines.length > 0;
  return (
    <section className={`stage stage-${mood}`} data-call={small} aria-label="Call with Aria">
      <Drop mood={mood} voices={call.voices} inCall={small} />
      {phase !== "idle" ? <InCall call={call} onEnd={onEnd} />
        : small ? <Finished call={call} onStart={onStart} />
        : <Ready config={config} orderId={orderId} onStart={onStart} />}
    </section>
  );
}

function Finished({ call, onStart }: Pick<Props, "call" | "onStart">) {
  return (
    <div className="incall">
      <div>
        <p className="incall-word">Call ended</p>
        <p className="incall-hint">
          {call.lengthMs !== null && `It lasted ${clock(call.lengthMs)}. `}
          {call.callId && <a href={`#/history/${call.callId}`}>Open the record</a>}
        </p>
      </div>
      <button className="call-button call-again" onClick={onStart}><Handset /> Start a new call</button>
    </div>
  );
}

function Ready({ config, orderId, onStart }: Pick<Props, "config" | "orderId" | "onStart">) {
  const missing = config.missingKeys;
  const example = EXAMPLES[orderId];
  return (
    <div className="ready">
      <p className="ready-about">Aura Skincare's voice agent. Talk to her in English, Hindi or a mix of both.</p>
      <button className="call-button" onClick={onStart} disabled={missing.length > 0} aria-describedby="start-note">
        <Handset /> Start call
      </button>
      <p id="start-note" className="ready-note">
        {missing.length > 0 ? `Not possible yet. The server is missing ${missing.join(", ")}.` : `Chrome will ask for your microphone. Calls last up to ${config.maxCallMinutes} minutes.`}
      </p>
      {example && (
        <p className="ready-say" key={orderId}>
          <span>Try saying</span>
          <Example say={example.say} />
        </p>
      )}
    </div>
  );
}

function InCall({ call, onEnd }: Pick<Props, "call" | "onEnd">) {
  const { phase } = call;
  const elapsed = useElapsed(phase === "asking" || phase === "connecting" ? null : call.startedAt);
  const lastWait = call.lines.findLast((line) => line.latencyMs !== undefined)?.latencyMs;
  const { word, hint } = phase === "live" ? TURN[call.status] : WAITING[phase as keyof typeof WAITING];
  return (
    <div className="incall">
      <div role="status">
        <p className="incall-word" key={word}>{word}</p>
        <p className="incall-hint">{hint}</p>
      </div>
      <dl className="incall-facts">
        <div><dt>Call time</dt><dd role="timer">{clock(elapsed)}</dd></div>
        <div><dt>Last reply took</dt><dd>{lastWait === undefined ? "–" : seconds(lastWait)}</dd></div>
      </dl>
      <button className="call-button call-end" onClick={onEnd} disabled={phase === "ending"}>
        <Handset /> {phase === "live" || phase === "reconnecting" ? "End call" : phase === "ending" ? "Ending" : "Cancel"}
      </button>
    </div>
  );
}

const Handset = () => (
  <svg className="handset" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6.6 10.8c1.4 2.8 3.8 5.2 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.6.1.3 0 .7-.3 1z" fill="currentColor" />
  </svg>
);
