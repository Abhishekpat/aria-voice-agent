import type { CallState } from "./state.ts";

const LIVE = [
  { status: "listening", word: "Listening", hint: "Your turn. Speak normally." },
  { status: "thinking", word: "Thinking", hint: "Aria is working out her reply." },
  { status: "speaking", word: "Speaking", hint: "Aria is talking. You can interrupt her." },
] as const;

const NOT_LIVE = {
  idle: { word: "Ready", hint: "Press Start call. Chrome will ask for your microphone." },
  asking: { word: "Waiting", hint: "Choose Allow in Chrome's microphone message." },
  connecting: { word: "Calling", hint: "Connecting to Aria." },
  ending: { word: "Ending", hint: "Saving the call." },
} as const;

/** Who has the turn. The colour, the word and its position all change, so none has to be relied on alone. */
export function StatePlate({ call }: { call: CallState }) {
  if (call.phase !== "live") {
    const { word, hint } = NOT_LIVE[call.phase];
    return (
      <div className="plate plate-quiet" role="status">
        <span className="plate-on">{word}</span>
        <span className="plate-hint">{hint}</span>
      </div>
    );
  }
  return (
    <div className={`plate plate-${call.status}`}>
      {LIVE.map(({ status, word }) => (
        <span key={status} className={status === call.status ? "plate-on" : "plate-off"} aria-hidden="true">{word}</span>
      ))}
      <span className="plate-hint" role="status">
        <span className="for-screen-readers">{LIVE.find((state) => state.status === call.status)?.word}. </span>
        {LIVE.find((state) => state.status === call.status)?.hint}
      </span>
    </div>
  );
}
