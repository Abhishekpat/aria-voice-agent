import type { ReactNode } from "react";

interface Props {
  /** "problem" is red and read out at once. "note" is for things that need no action. */
  kind: "problem" | "note";
  title: string;
  detail?: string;
  action?: ReactNode;
  onDismiss?: () => void;
}

/** One message across the top of the page. */
export function Banner({ kind, title, detail, action, onDismiss }: Props) {
  return (
    <div className={`banner banner-${kind}`} role={kind === "problem" ? "alert" : "status"}>
      <p><b>{title}</b> {detail}</p>
      {action}
      {onDismiss && <button className="text-button" onClick={onDismiss}>Dismiss</button>}
    </div>
  );
}
