import type { QualityCheck, QualityReport } from "../../../server/domain/types.ts";
import { JUDGES } from "../lib/words.ts";

interface Props {
  report: QualityReport | null;
  gaveUp: boolean;
  scoring: boolean;
  message: string | null;
  onScoreAgain: () => void;
}

/** Marks lost first, then full marks, then checks that did not count. */
const ORDER: Record<QualityCheck["status"], number> = { FAIL: 0, PASS: 1, NOT_REVIEWED: 2, NOT_APPLICABLE: 3 };

/** The score and where the marks went, largest loss first. */
export function Scorecard({ report, gaveUp, scoring, message, onScoreAgain }: Props) {
  const checks = report?.checks.toSorted((a, b) => ORDER[a.status] - ORDER[b.status] || b.marksLost - a.marksLost);
  return (
    <aside className="scorecard">
      <div className="score">
        {report && report.score !== null && <p><strong>{report.score}</strong> out of 100</p>}
        {report && report.score === null && <p className="score-none">No score. There was nothing on this call to check.</p>}
        {!report && <p className="score-none" role="status">{gaveUp ? "This call has no score yet. Press Score again." : "Scoring this call."}</p>}
        {report?.critical && <p className="score-critical">A critical mistake limits this score, whatever else went well.</p>}
      </div>
      <div className="score-again">
        <button className="button" onClick={onScoreAgain} disabled={scoring}>{scoring ? "Reading the call again" : "Score again"}</button>
        <p role="status">{message}</p>
      </div>
      {checks && (
        <>
          <h2>Marks lost, largest first</h2>
          <ul className="checks">{checks.map((check) => <CheckRow key={check.id} check={check} />)}</ul>
        </>
      )}
    </aside>
  );
}

function CheckRow({ check }: { check: QualityCheck }) {
  return (
    <li className={`check check-${check.status.toLowerCase()}`}>
      <span>{check.label}<small>{JUDGES[check.judgedBy]}</small></span>
      <b>{resultText(check)}</b>
    </li>
  );
}

/** A check that never ran must not look like one that was passed. */
function resultText({ status, marksLost, weight }: QualityCheck): string {
  switch (status) {
    case "FAIL": return `Lost ${marksLost} of ${weight}`;
    case "PASS": return `Full ${weight}`;
    case "NOT_APPLICABLE": return "Did not come up";
    case "NOT_REVIEWED": return "Not reviewed, not counted";
  }
}
