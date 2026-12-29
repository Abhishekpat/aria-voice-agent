import type { CallListItem } from "../../../server/protocol.ts";
import { getCalls } from "../lib/api.ts";
import { useLoad } from "../lib/useLoad.ts";
import { outcome } from "../lib/words.ts";
import { MarkedCall } from "./MarkedCall.tsx";

/** Calls that need attention first. Calls without a score go last. */
const lowestFirst = (a: CallListItem, b: CallListItem) =>
  (a.quality?.score ?? Infinity) - (b.quality?.score ?? Infinity);

/** Every scored call, lowest score first, and the chosen one marked like an exam paper. */
export function QualityPage({ selected }: { selected: string | null }) {
  const { data, error, reload } = useLoad(getCalls, "calls");
  const calls = data?.filter((call) => call.quality).sort(lowestFirst);
  const openId = selected ?? calls?.[0]?.id ?? null;

  return (
    <div className="quality" data-chosen={selected !== null}>
      <section className="quality-list" aria-label="Scored calls">
        <h1>Lowest score first</h1>
        {error && (
          <div className="inline-error" role="alert">
            <p>{error}</p><button className="text-button" onClick={reload}>Load calls again</button>
          </div>
        )}
        {!data && !error && <p className="panel-note" role="status">Loading scores.</p>}
        {calls?.length === 0 && <p className="panel-note">No scores yet. A call is scored a few seconds after it ends.</p>}
        <ul>
          {calls?.map((call) => (
            <li key={call.id}>
              <a href={`#/quality/${call.id}`} aria-current={call.id === openId || undefined}>
                <span><b>{call.id}</b><span>{call.record ? outcome(call.record) : ""}</span></span>
                {call.quality?.score != null ? <strong>{call.quality.score}</strong> : <span>No score</span>}
              </a>
            </li>
          ))}
        </ul>
      </section>
      {openId && <MarkedCall key={openId} id={openId} onScored={reload} />}
    </div>
  );
}
