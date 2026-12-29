import { useState } from "react";
import type { CallDetail } from "../../../server/protocol.ts";
import { clock } from "../lib/format.ts";
import { describeTool } from "../lib/words.ts";

interface Props {
  call: CallDetail;
  gaveUp: boolean;
  onRetry: () => void;
}

/** The structured record exactly as the server saved it, then the tools behind it. */
export function RecordData({ call, gaveUp, onRetry }: Props) {
  const [copied, setCopied] = useState<string | null>(null);
  const text = call.record ? JSON.stringify(call.record, null, 2) : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text ?? "");
      setCopied("Copied.");
    } catch {
      setCopied("Chrome did not allow copying. Select the text instead.");
    }
  }

  return (
    <aside className="data">
      <div className="panel-head">
        <h2>Structured record</h2>
        {text && <button className="text-button" onClick={copy}>Copy JSON</button>}
      </div>
      <p className="panel-note" role="status">{copied}</p>
      {text && <pre className="json" tabIndex={0}>{text}</pre>}
      {!text && !gaveUp && <p className="panel-note" role="status">Writing the record. This takes a few seconds.</p>}
      {(!call.record || !call.quality) && gaveUp && (
        <div className="inline-error" role="alert">
          <p>{call.record ? "The quality score" : "The structured record"} was not written within 30 seconds. The transcript is safe.</p>
          <button className="text-button" onClick={onRetry}>Look again</button>
        </div>
      )}

      <h2>Tools used</h2>
      {call.events.length === 0 && <p className="panel-note">None on this call.</p>}
      <ol className="tools">
        {call.events.map((event, i) => (
          <li key={i}>
            <span className="tools-time">{clock(event.at - Date.parse(call.startedAt))}</span>
            <div>
              <b>{describeTool(event).title}</b>
              <code>{event.tool}({shortArgs(event.args)})</code>
              <code>{event.code}</code>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}

/** The handoff summary is already on the slip, so leave it out here. */
const shortArgs = (args: Record<string, unknown>) =>
  Object.entries(args).filter(([name]) => name !== "summary").map(([, value]) => String(value)).join(", ");
