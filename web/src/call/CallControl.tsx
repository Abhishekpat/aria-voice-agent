import type { AppConfig } from "../../../server/protocol.ts";
import { clock, clockTime } from "../lib/format.ts";
import type { CallState } from "./state.ts";
import { useElapsed } from "./useElapsed.ts";

interface Props {
  call: CallState;
  config: AppConfig;
  onStart: () => void;
  onEnd: () => void;
}

/** The timer, and the one button that starts and ends calls. */
export function CallControl({ call, config, onStart, onEnd }: Props) {
  const running = call.phase === "live" || call.phase === "ending";
  const elapsed = useElapsed(running ? call.startedAt : null);
  const missing = config.missingKeys;

  return (
    <div className="control">
      <div className="control-info">
        <span className="stamp control-timer" role="timer" aria-label="Call length">{clock(elapsed)}</span>
        {running && call.callId && call.startedAt
          ? <span>{call.callId}, started {clockTime(new Date(call.startedAt).toISOString())}</span>
          : <span>Calls end by themselves after {config.maxCallMinutes} minutes.</span>}
      </div>
      {call.phase === "idle"
        ? (
          <button className="start" onClick={onStart} disabled={missing.length > 0} aria-describedby="start-reason">
            Start call
            {missing.length > 0 && (
              <small id="start-reason">Not possible yet. The server is missing {missing.join(", ")}.</small>
            )}
          </button>
        )
        : (
          <button className="end" onClick={onEnd} disabled={call.phase === "ending"}>
            {call.phase === "live" ? "End call" : call.phase === "ending" ? "Ending the call" : "Cancel"}
          </button>
        )}
    </div>
  );
}
