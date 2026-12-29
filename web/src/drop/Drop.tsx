import { useEffect, useRef, useState } from "react";
import { Loudness, type Voices } from "../audio/voices.ts";
import { DropRenderer } from "./renderer.ts";

export type Mood = "ready" | "listening" | "thinking" | "speaking";

/** The stage changes colour with whoever has the turn. The same colours are in stage.css for the still version. */
const STAGE: Record<Mood, [number, number, number]> = {
  ready: [185, 217, 230], listening: [190, 226, 211], thinking: [243, 212, 207], speaking: [184, 205, 241],
};
const MAX_SHARPNESS = 1.5; // more than this costs a lot of power and is hard to see
const SLOW_FRAME_MS = 24;

interface Props {
  mood: Mood;
  voices: Voices | null;
  /** During a call the drop moves to the left, to make room for the words. */
  inCall: boolean;
}

/** Aria, as a drop of serum. It moves with both voices and comes apart while she thinks. */
export function Drop({ mood, voices, inCall }: Props) {
  const element = useRef<HTMLCanvasElement>(null);
  const [still, setStill] = useState(false);
  // The animation reads the newest values without restarting.
  const now = useRef({ mood, inCall, customer: null as Loudness | null, aria: null as Loudness | null });
  now.current.mood = mood;
  now.current.inCall = inCall;

  useEffect(() => {
    now.current.customer = voices && new Loudness(voices.customer);
    now.current.aria = voices && new Loudness(voices.aria);
  }, [voices]);

  useEffect(() => {
    const canvas = element.current;
    if (!canvas) return;
    try {
      return animate(canvas, () => now.current, () => setStill(true));
    } catch (error) {
      console.warn("Showing a still drop:", error);
      setStill(true);
    }
  }, []);

  return still ? <div className="drop-still" aria-hidden="true" /> : <canvas ref={element} className="drop" aria-hidden="true" />;
}

interface Now { mood: Mood; inCall: boolean; customer: Loudness | null; aria: Loudness | null }

function animate(canvas: HTMLCanvasElement, read: () => Now, onLost: () => void): () => void {
  const renderer = new DropRenderer(canvas);
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  let sharpness = Math.min(window.devicePixelRatio || 1, MAX_SHARPNESS);
  let before = performance.now();
  let average = 16;
  let time = 2;
  let split = 0, customer = 0, aria = 0;
  let call = read().inCall ? 1 : 0;
  let color = STAGE[read().mood];
  let lean: [number, number] = [0, 0];
  let pointer: [number, number] = [0, 0];
  let frame = 0;
  let wordFor = "";
  let dot: [number, number, number] = [0, 0, 1];

  function draw(at: number) {
    frame = requestAnimationFrame(draw);
    const seconds = Math.min(0.05, (at - before) / 1000);
    average += (Math.min(100, at - before) - average) * 0.05;
    before = at;
    if (average > SLOW_FRAME_MS && sharpness > 0.5) { // a slower computer gets a softer picture, not a jerky one
      sharpness *= 0.8;
      average = 16;
    }

    const width = Math.max(1, Math.round(canvas.clientWidth * sharpness));
    const height = Math.max(1, Math.round(canvas.clientHeight * sharpness));
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });

    const state = read();
    /** Moves a value towards its target at the same pace on every screen. */
    const ease = (from: number, to: number, pace: number) => to + (from - to) * Math.exp(-pace * seconds);
    call = ease(call, state.inCall ? 1 : 0, 5);
    split = ease(split, state.mood === "thinking" && !calm.matches ? 1 : 0, 6);
    customer = ease(customer, state.mood === "listening" ? Math.min(1, (state.customer?.now() ?? 0) * 1.6) : 0, 12);
    aria = ease(aria, Math.min(1, (state.aria?.now() ?? 0) * 1.5), 14);
    color = color.map((value, i) => ease(value, STAGE[state.mood][i]!, 4)) as typeof color;
    lean = lean.map((value, i) => ease(value, pointer[i]!, 3)) as typeof lean;
    time += seconds * (calm.matches ? 0.12 : 1);

    const words = canvas.parentElement?.querySelector<HTMLElement>(".ready");
    if (words) { // the big word gets the space above the text, whatever the size of the window
      const free = Math.round(words.offsetTop * sharpness);
      if (wordFor !== `${width}x${height}x${free}`) {
        const word = paintWord(width, height, free);
        renderer.setWord(word.picture);
        dot = word.dot;
        wordFor = `${width}x${height}x${free}`;
      }
    }
    // Ready: the dot of the "i" in Aria. In a call: on its own, left of the words, or above them on a phone.
    const tall = height > width * 0.75;
    const alone = tall
      ? [width * 0.5, height * 0.25, Math.min(width * 0.17, height * 0.17)] as const
      : [width * 0.25, height * 0.46, Math.min(width * 0.15, height * 0.29)] as const;
    const mix = (i: 0 | 1 | 2) => dot[i] + (alone[i] - dot[i]) * call;
    renderer.draw({
      middle: [mix(0), mix(1)], radius: mix(2),
      lean, time, customer, aria, split, wordShown: Math.max(0, 1 - call * 1.6),
      stageColor: color.map((value) => value / 255) as typeof color,
    });
  }

  const follow = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    const reach = (value: number) => Math.max(-1, Math.min(1, value)) * 0.1;
    pointer = [reach((event.clientX - box.left) / box.width * 2 - 1), reach(1 - (event.clientY - box.top) / box.height * 2)];
  };
  const lost = (event: Event) => { event.preventDefault(); onLost(); };
  const repaint = () => { wordFor = ""; };
  window.addEventListener("pointermove", follow, { passive: true });
  canvas.addEventListener("webglcontextlost", lost);
  void document.fonts.load('700 40px "Laila"').then(repaint); // the word is drawn again in the right font
  frame = requestAnimationFrame(draw);

  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", follow);
    canvas.removeEventListener("webglcontextlost", lost);
  };
}

/** "Aria" with a dotless i, almost as wide as the stage, and the place where the drop goes: x, y and radius. */
function paintWord(width: number, height: number, free: number): { picture: HTMLCanvasElement; dot: [number, number, number] } {
  const picture = Object.assign(document.createElement("canvas"), { width, height });
  const paint = picture.getContext("2d")!;
  const letters = Math.min(width * 0.45, free * 0.8);
  paint.font = `700 ${letters}px "Laila", serif`;
  const [ar, ari, aria] = ["Ar", "Arı", "Arıa"].map((text) => paint.measureText(text).width) as [number, number, number];
  const left = (width - aria) / 2;
  const line = (free + letters * 1.14) / 2; // the letters stand on this. With the drop they are 1.14 letters tall
  paint.fillText("Arıa", left, line);
  const radius = letters * 0.28;
  return { picture, dot: [left + (ar + ari) / 2, line - letters * 0.54 - radius * 1.12, radius] };
}
