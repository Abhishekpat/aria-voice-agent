import { languageOf } from "../lib/format.ts";

/** A sentence to say to Aria. The order number never breaks across two lines. */
export const Example = ({ say }: { say: string }) => (
  <b lang={languageOf(say)}>
    {say.split(/(ORD-\d+)/).map((part, i) => (i % 2 ? <span className="whole" key={i}>{part}</span> : part))}
  </b>
);
