import type { ToolEvent } from "../../../server/domain/types.ts";
import { describeTool } from "../lib/words.ts";

/** What Aria did in the order system, beside the line that caused it. */
export function ToolNote({ event }: { event: ToolEvent }) {
  const { title, detail } = describeTool(event);
  return (
    <div className="tool-note" data-ok={event.ok}>
      <b>{title}</b>
      <span>{detail}</span>
    </div>
  );
}
