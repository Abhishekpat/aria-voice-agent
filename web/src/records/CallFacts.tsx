import type { CallDetail } from "../../../server/protocol.ts";
import { callLength, dateTime, seconds, speedLabel } from "../lib/format.ts";
import { Grade } from "./Grade.tsx";
import { endReason, INTENTS, outcome, SENTIMENTS } from "../lib/words.ts";

/** The facts of one call. */
export function CallFacts({ call }: { call: CallDetail }) {
  const { record, quality } = call;
  const waits = call.transcript.flatMap((line) => line.latencyMs ?? []);
  const averageWait = waits.length ? waits.reduce((sum, wait) => sum + wait, 0) / waits.length : null;

  const facts: [string, string][] = [
    ["Started", dateTime(call.startedAt)],
    ["Length", callLength(call.startedAt, call.endedAt) ?? "Still running"],
    ["Ending", endReason(call.endReason)],
  ];
  if (averageWait !== null) facts.push(["Average reply time", seconds(averageWait)]);
  if (record) {
    facts.push(
      ["Customer wanted", INTENTS[record.customer_intent] ?? record.customer_intent],
      ["Outcome", outcome(record)],
      ["Order", record.order_id ?? "None"],
      ["Customer verified", record.customer_verified ? "Yes" : "No"],
      ["Language", record.language],
      ["Customer mood", SENTIMENTS[record.customer_sentiment] ?? record.customer_sentiment],
      ["Voice", `${speedLabel(record.voice_settings.speed)}, ${record.voice_settings.tone}, ${record.voice_settings.reply_length}`],
    );
  }

  return (
    <aside className="facts">
      <a href="#/history">All calls</a>
      <h1>{call.id}</h1>
      {record && <p className="facts-summary">{record.call_summary}</p>}
      <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {quality && (
        <p className="facts-score">
          <a href={`#/quality/${call.id}`}><Grade score={quality.score} /> See how it was marked</a>
        </p>
      )}
    </aside>
  );
}
