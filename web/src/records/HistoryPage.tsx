import { useEffect } from "react";
import type { CallListItem } from "../../../server/protocol.ts";
import { getCalls } from "../lib/api.ts";
import { callLength, dateTime } from "../lib/format.ts";
import { useLoad } from "../lib/useLoad.ts";
import { endReason, outcome } from "../lib/words.ts";
import { Product } from "../call/Product.tsx";
import { MiniStrip } from "../strip/MiniStrip.tsx";
import { Grade } from "./Grade.tsx";
import { isBeingWritten } from "./useCallRecord.ts";

/** Every call, newest first. */
export function HistoryPage() {
  const { data: calls, error, reload } = useLoad(getCalls, "calls");

  // A call that just ended gets its summary and score a few seconds later.
  const waiting = calls?.some(isBeingWritten) ?? false;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(reload, 3_000);
    return () => window.clearInterval(timer);
  }, [waiting, reload]);

  return (
    <div className="history">
      <h1>Call history</h1>
      {error && (
        <div className="inline-error" role="alert">
          <p>{error}</p><button className="text-button" onClick={reload}>Load calls again</button>
        </div>
      )}
      {!calls && !error && <p className="page-note" role="status">Loading calls.</p>}
      {calls?.length === 0 && <p className="page-note">No calls yet. Your first one will appear here when it ends.</p>}
      {calls && calls.length > 0 && (
        <table className="calls">
          <thead>
            <tr>
              <th>Order</th><th>Call</th><th>What happened</th><th>Who spoke when</th><th>Length</th><th className="cell-score">Score</th>
            </tr>
          </thead>
          <tbody>{calls.map((call) => <CallRow key={call.id} call={call} />)}</tbody>
        </table>
      )}
    </div>
  );
}

function CallRow({ call }: { call: CallListItem }) {
  const { record, quality } = call;
  const summary = record?.call_summary
    ?? (isBeingWritten(call) ? "Writing the summary." : call.endedAt ? "No summary was written." : "Still running.");
  return (
    <tr>
      <td className="cell-order"><Product orderId={record?.order_id ?? null} /></td>
      <td className="cell-id"><a href={`#/history/${call.id}`}>{call.id}</a>{dateTime(call.startedAt)}</td>
      <td className="cell-about">
        <span>{summary}</span>
        <small>{[record?.order_id, record ? outcome(record) : endReason(call.endReason)].filter(Boolean).join(", ")}</small>
      </td>
      <td className="cell-strip">{call.overview && <MiniStrip overview={call.overview} />}</td>
      <td className="cell-length">{callLength(call.startedAt, call.endedAt) ?? "Running"}</td>
      <td className="cell-score"><Grade score={quality?.score} /></td>
    </tr>
  );
}
