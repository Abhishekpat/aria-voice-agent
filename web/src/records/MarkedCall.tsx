import { useState } from "react";
import type { CallDetail } from "../../../server/protocol.ts";
import type { QualityFinding, QualityReport } from "../../../server/domain/types.ts";
import { TranscriptRow } from "../call/TranscriptRow.tsx";
import { scoreAgain } from "../lib/api.ts";
import { languageOf } from "../lib/format.ts";
import { CAUSES } from "../lib/words.ts";
import { Scorecard } from "./Scorecard.tsx";
import { splitByQuotes } from "./underline.ts";
import { useCallRecord } from "./useCallRecord.ts";

/** One call's transcript, with the words that lost marks underlined and the reason in the margin. */
export function MarkedCall({ id, onScored }: { id: string; onScored: () => void }) {
  const { call, error, gaveUp, retry } = useCallRecord(id);
  const [newReport, setNewReport] = useState<QualityReport | null>(null);
  const [scoring, setScoring] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function score() {
    setScoring(true);
    setMessage(null);
    try {
      setNewReport(await scoreAgain(id));
      setMessage("Scored again just now.");
      onScored(); // the list on the left may change order
    } catch (problem) {
      setMessage((problem as Error).message);
    } finally {
      setScoring(false);
    }
  }

  if (!call) {
    return error
      ? <div className="inline-error" role="alert"><p>{error}</p><button className="text-button" onClick={retry}>Try again</button></div>
      : <p className="page-note" role="status">Loading {id}.</p>;
  }
  const report = newReport ?? call.quality;
  return (
    <>
      <section className="marked" aria-label={`${id}, marked`}>
        <div className="panel-head">
          <a className="back" href="#/quality">All scores</a>
          <h2>{id}, marked</h2>
          <a href={`#/history/${id}`}>Open the call record</a>
        </div>
        <ol className="rows">
          {call.transcript.map((line) => (
            <MarkedRow key={line.n} line={line} findings={report?.findings.filter((finding) => finding.line === line.n) ?? []} />
          ))}
        </ol>
      </section>
      <Scorecard report={report} gaveUp={gaveUp} scoring={scoring} message={message} onScoreAgain={score} />
    </>
  );
}

function MarkedRow({ line, findings }: { line: CallDetail["transcript"][number]; findings: QualityFinding[] }) {
  const parts = splitByQuotes(line.text, findings.map((finding) => finding.quote));
  return (
    <TranscriptRow line={line} aside={findings.map((finding, i) => <Mark key={i} finding={finding} />)}>
      {parts.map((part, i) => (part.marked ? <mark key={i}>{part.text}</mark> : part.text))}
    </TranscriptRow>
  );
}

/** The examiner's note in the margin. */
function Mark({ finding }: { finding: QualityFinding }) {
  return (
    <div className="mark-note">
      <strong>{finding.marksLost > 0 ? `−${finding.marksLost}` : "Note"}</strong>
      <div>
        <p className="mark-reason">{finding.reason}</p>
        <p lang={languageOf(finding.expected)}><b>Better:</b> {finding.expected}</p>
        <p className="mark-cause">{CAUSES[finding.cause] ?? finding.cause}</p>
      </div>
    </div>
  );
}
