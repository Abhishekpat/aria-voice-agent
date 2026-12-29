import { Fragment } from "react";
import type { Handoff, ToolEvent, TranscriptLine } from "../../../server/domain/types.ts";
import { HandoffSlip } from "./HandoffSlip.tsx";
import { ToolNote } from "./ToolNote.tsx";
import { TranscriptRow } from "./TranscriptRow.tsx";

interface Props {
  lines: TranscriptLine[];
  events: ToolEvent[];
  handoff: Handoff | null;
  /** On the record page: the line being pointed at on the voice strip. */
  currentLine?: number;
}

/** The transcript rows with each tool beside its line, and the handoff slip where it happened. */
export function Conversation({ lines, events, handoff, currentLine }: Props) {
  const handoffLine = handoff
    ? lineFor(events.find((event) => event.tool === "transfer_to_human" && event.ok)?.afterLine ?? Infinity, lines)
    : null;
  return lines.map((line) => (
    <Fragment key={line.n}>
      <TranscriptRow
        line={line}
        current={line.n === currentLine}
        aside={events
          .filter((event) => lineFor(event.afterLine, lines) === line.n)
          .map((event, i) => <ToolNote key={i} event={event} />)}
      />
      {handoff && handoffLine === line.n && <li className="row-slip"><HandoffSlip handoff={handoff} /></li>}
    </Fragment>
  ));
}

/** The line itself, or the closest one before it. The first line if there is none. */
function lineFor(n: number, lines: TranscriptLine[]): number | null {
  return (lines.findLast((line) => line.n <= n) ?? lines[0])?.n ?? null;
}
