import type { QualityCheck, QualityReport } from "../../../server/domain/types.ts";
import { gradeLevel } from "./Grade.tsx";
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
      <div className="score" data-level={gradeLevel(report?.score)}>
        <Bottle score={report?.score ?? 0} />
        <div>
          {report && report.score !== null && <p><strong>{report.score}</strong> out of 100</p>}
          {report && report.score === null && <p>No score. There was nothing on this call to check.</p>}
          {!report && <p role="status">{gaveUp ? "This call has no score yet. Press Score again." : "Scoring this call."}</p>}
          {report?.critical && <p className="score-critical">A critical mistake limits this score, whatever else went well.</p>}
        </div>
      </div>
      <div className="score-again">
        <button className="button" onClick={onScoreAgain} disabled={scoring}>{scoring ? "Reading the call again" : "Score again"}</button>
        <p role="status">{message}</p>
      </div>
      {checks && (
        <>
          <h2>How it was marked</h2>
          <ul className="checks">{checks.map((check) => <CheckRow key={check.id} check={check} />)}</ul>
        </>
      )}
    </aside>
  );
}

/** A serum bottle filled to the score. */
function Bottle({ score }: { score: number }) {
  const full = (score / 100) * 84;
  return (
    <svg viewBox="0 0 74 142" aria-hidden="true">
      <clipPath id="glass"><path d="M27 46h20v7c13 4 20 11 20 24v49a12 12 0 0 1-12 12H19a12 12 0 0 1-12-12V77c0-13 7-20 20-24z" /></clipPath>
      <path d="M31 8c0-10 12-10 12 0l2 24H29z" fill="#12303a" /><rect x="24" y="31" width="26" height="13" rx="3" fill="#fff" />
      <g clipPath="url(#glass)">
        <rect width="74" height="142" fill="#fff" fillOpacity=".75" />
        <rect className="fill" x="0" y={138 - full} width="74" height={full} fill="#ee9420" />
        <path d="M54 46h20v96H54z" fill="#a35200" fillOpacity=".16" />
      </g>
      <path d="M17 78v36" stroke="#fff" strokeOpacity=".85" strokeWidth="4" strokeLinecap="round" />
    </svg>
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
