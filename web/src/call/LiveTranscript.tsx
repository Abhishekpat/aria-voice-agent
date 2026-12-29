import { useLayoutEffect, useRef, useState } from "react";
import { languageOf } from "../lib/format.ts";
import { Conversation } from "./Conversation.tsx";
import type { CallState } from "./state.ts";
import { ThingsToTry } from "./ThingsToTry.tsx";

/** The growing transcript. Follows the newest line unless the reader has scrolled up. */
export function LiveTranscript({ call }: { call: CallState }) {
  const { lines, events, handoff, partial, phase } = call;
  const box = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);

  useLayoutEffect(() => {
    if (following && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, events, handoff, partial, following]);

  function onScroll() {
    const element = box.current;
    if (element) setFollowing(element.scrollHeight - element.scrollTop - element.clientHeight < 48);
  }

  const isEmpty = lines.length === 0 && !partial;
  // Aria's line grows word by word. Screen readers get it once, when the turn has passed on.
  const isGrowing = phase === "live" && call.status === "speaking" && lines.at(-1)?.role === "aria";
  const settled = isGrowing ? lines.slice(0, -1) : lines;

  return (
    <section className="talk" aria-label="Transcript">
      <div className="talk-head" aria-hidden="true">
        <span>Time</span><span>Said</span><span>What Aria did</span>
      </div>
      <div className="talk-scroll" ref={box} onScroll={onScroll} tabIndex={0} role="group" aria-label="Transcript lines">
        {isEmpty
          ? <ThingsToTry phase={phase} />
          : (
            <ol className="rows">
              <Conversation lines={lines} events={events} handoff={handoff} />
              {partial && (
                <li className="row customer row-partial">
                  <span className="row-time">now</span>
                  <div className="row-said">
                    <div className="row-who"><b>Customer</b><span>still talking</span></div>
                    <p lang={languageOf(partial)}>{partial}</p>
                  </div>
                  <div className="row-aside" />
                </li>
              )}
            </ol>
          )}
      </div>
      {!following && (
        <button className="button jump" onClick={() => setFollowing(true)}>Go to the latest line</button>
      )}
      <div className="for-screen-readers" role="log" aria-live="polite">
        {settled.map((line) => (
          <p key={line.n} lang={languageOf(line.text)}>{line.role === "aria" ? "Aria" : "Customer"}: {line.text}</p>
        ))}
      </div>
    </section>
  );
}
