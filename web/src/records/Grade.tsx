/** Good, fair or poor. The colour repeats what the number says, so it is never needed alone. */
export function gradeLevel(score: number | null | undefined): "good" | "fair" | "poor" | "none" {
  if (score == null) return "none";
  return score >= 85 ? "good" : score >= 60 ? "fair" : "poor";
}

/** A call's score, wherever calls are listed. */
export const Grade = ({ score }: { score: number | null | undefined }) => (
  <span className="grade" data-level={gradeLevel(score)}>{score ?? "No score"}</span>
);
