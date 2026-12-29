import type { CallDetail } from "../../../server/protocol.ts";
import { callLength, dateTime, seconds, speedLabel } from "../lib/format.ts";
import { endReason, INTENTS, outcome, SENTIMENTS } from "../lib/words.ts";

/** The particulars of a call, listed like the side panel of a carton. */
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
      <h1 className="stamp">{call.id}</h1>
      {record && <p className="facts-summary">{record.call_summary}</p>}
      <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {quality && (
        <p className="facts-score">
          <a href={`#/quality/${call.id}`}>{quality.score === null ? "No score. See why" : `Scored ${quality.score} out of 100. See marks`}</a>
        </p>
      )}
    </aside>
  );
}
