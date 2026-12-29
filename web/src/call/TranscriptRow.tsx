import type { ReactNode } from "react";
import type { TranscriptLine } from "../../../server/domain/types.ts";
import { clock, languageOf, seconds } from "../lib/format.ts";

interface Props {
  line: TranscriptLine;
  /** The right-hand column: tool activity, or marks lost on the Quality page. */
  aside?: ReactNode;
  /** The text with words underlined. Without it the plain text is shown. */
  children?: ReactNode;
  current?: boolean;
}

/** One line of a conversation, used on the Live call, Call record and Quality pages. */
export function TranscriptRow({ line, aside, children, current }: Props) {
  const isAria = line.role === "aria";
  return (
    <li className={`row ${line.role}`} id={`line-${line.n}`} aria-current={current || undefined}>
      <span className="row-time">{clock(line.atMs)}</span>
      <div className="row-said">
        <div className="row-who">
          <b>{isAria ? "Aria" : "Customer"}</b>
          {line.latencyMs !== undefined && <span>replied in {seconds(line.latencyMs)}</span>}
          {line.interrupted && <span className="row-cut">interrupted here</span>}
        </div>
        <p lang={languageOf(line.text)}>{children ?? line.text}</p>
      </div>
      <div className="row-aside">{aside}</div>
    </li>
  );
}
