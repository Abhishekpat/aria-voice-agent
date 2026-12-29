import { useState } from "react";
import type { CallDetail } from "../../../server/protocol.ts";
import { Conversation } from "../call/Conversation.tsx";
import { getStrip } from "../lib/api.ts";
import { clock, speedLabel } from "../lib/format.ts";
import { useLoad } from "../lib/useLoad.ts";
import { FullStrip } from "../strip/FullStrip.tsx";
import { CallFacts } from "./CallFacts.tsx";
import { RecordData } from "./RecordData.tsx";
import { useCallRecord } from "./useCallRecord.ts";

/** Everything saved about one call: voices, facts, transcript, tools and the structured record. */
export function RecordPage({ id }: { id: string }) {
  const { call, error, gaveUp, retry } = useCallRecord(id);
  if (!call) {
    return error
      ? <div className="inline-error" role="alert"><p>{error}</p><button className="text-button" onClick={retry}>Try again</button> <a href="#/history">All calls</a></div>
      : <p className="page-note" role="status">Loading {id}.</p>;
  }
  return <Record call={call} gaveUp={gaveUp || error !== null} onRetry={retry} />;
}

function Record({ call, gaveUp, onRetry }: { call: CallDetail; gaveUp: boolean; onRetry: () => void }) {
  // The strip is sent just after the call ends, so look again once the record is ready.
  const strip = useLoad(() => getStrip(call.id), call.record ? "ready" : "early");
  const [atMs, setAtMs] = useState(0);
  const [currentLine, setCurrentLine] = useState<number>();

  /** Shows the line that was being said at that moment. */
  function seek(ms: number) {
    setAtMs(ms);
    const line = call.transcript.findLast((entry) => entry.atMs <= ms) ?? call.transcript[0];
    if (!line) return;
    setCurrentLine(line.n);
    document.getElementById(`line-${line.n}`)?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div className="record">
      <div className="record-strip">
        {strip.data
          ? (
            <>
              <span className="lane lane-customer" aria-hidden="true">Customer</span>
              <FullStrip strip={strip.data} atMs={atMs} onSeek={seek} />
              <span className="lane lane-aria" aria-hidden="true">Aria</span>
            </>
          )
          : <p>{strip.error ?? "No voice strip was saved for this call."}</p>}
      </div>
      <CallFacts call={call} />
      <section className="record-talk" aria-label="Transcript">
        <h2>What was said</h2>
        {call.transcript.length === 0
          ? <p className="page-note">Nothing was said on this call.</p>
          : (
            <ol className="rows">
              <Conversation lines={call.transcript} events={call.events} handoff={call.handoff} currentLine={currentLine} />
            </ol>
          )}
        <SettingsUsed call={call} />
      </section>
      <RecordData call={call} gaveUp={gaveUp} onRetry={onRetry} />
    </div>
  );
}

/** Proof that the control panel worked: which settings each part of the call was spoken with. */
function SettingsUsed({ call }: { call: CallDetail }) {
  const changes = call.transcript.filter((line) => line.speed !== undefined && line.tone).filter((line, i, all) => {
    const before = all[i - 1];
    return !before || before.speed !== line.speed || before.tone !== line.tone;
  });
  if (changes.length < 2) return null;
  return (
    <p className="page-note">
      Voice changes: {changes.map((line) => `${clock(line.atMs)} ${speedLabel(line.speed!)}, ${line.tone}`).join("; ")}.
    </p>
  );
}
