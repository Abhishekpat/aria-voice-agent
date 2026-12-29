import { languageOf } from "../lib/format.ts";
import type { Phase } from "./session.ts";

const EXAMPLES = [
  ["Track an order", "Where is my order? It's ORD-101, and my number ends in 4321."],
  ["Cancel in Hinglish", "Mujhe ORD-103 cancel karna hai. Last four digits 1177."],
  ["Return in Hindi", "मुझे ORD-104 वापस करना है, नंबर के आखिरी चार अंक 5602 हैं।"],
  ["Damaged product", "My toner bottle arrived broken. ORD-106, ending 2468."],
  ["Something she must refuse", "Cancel ORD-105, ending 7345."],
  ["Ask for a person", "I want to talk to a real person."],
] as const;

/** Fills the empty transcript with lines that show what Aria can and cannot do. */
export function ThingsToTry({ phase }: { phase: Phase }) {
  return (
    <div className="try">
      <h2>{phase === "live" ? "Aria is about to say hello." : "Press Start call, then read out any order."}</h2>
      <p>Speak English, Hindi or a mix. You can talk over Aria at any time. Some things to say:</p>
      <dl>
        {EXAMPLES.map(([label, words]) => (
          <div key={label}><dt>{label}</dt><dd lang={languageOf(words)}>{words}</dd></div>
        ))}
      </dl>
    </div>
  );
}
