import { useEffect, useRef } from "react";
import { seconds } from "../lib/format.ts";
import { BANDS, BandReader } from "./bands.ts";
import { drawColumn, drawRules, fitCanvas, INK, layOutLanes } from "./drawing.ts";

/** The pause before a reply: Aria became audible at `endsAt`, `lengthMs` after the customer stopped. */
export interface Gap {
  endsAt: number; // performance.now()
  lengthMs: number;
}

/** What the strip listens to while a call is live. */
export interface StripSource {
  customer: AnalyserNode;
  aria: AnalyserNode;
  gaps: Gap[];
}

const PIXELS_PER_SECOND = 62;
const PEN_FROM_RIGHT = 70;
const FADE_PER_PIXEL = 0.72; // how quickly a line thins after a sound stops

/** The rolling voice strip. The pen stands still at the right and the paper moves left. */
export function LiveStrip({ source }: { source: StripSource | null }) {
  const element = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = element.current?.getContext("2d");
    if (!canvas || !element.current) return;
    const stop = source ? runStrip(element.current, canvas, source) : showBlankPaper(element.current, canvas);
    return stop;
  }, [source]);

  return (
    <canvas
      ref={element}
      className="live-strip"
      role="img"
      aria-label="Live voices: customer on top, Aria below, with Aria's response time marked between them"
    />
  );
}

function showBlankPaper(element: HTMLCanvasElement, canvas: CanvasRenderingContext2D): () => void {
  const draw = () => {
    const { width, height, scale } = fitCanvas(element);
    canvas.clearRect(0, 0, width, height);
    drawRules(canvas, 0, width, liveLanes(height, scale));
  };
  const observer = new ResizeObserver(draw);
  observer.observe(element);
  return () => observer.disconnect();
}

const liveLanes = (height: number, scale: number) => layOutLanes(height, 26 * scale, 7 * scale, BANDS, 0.6 * scale);

function runStrip(element: HTMLCanvasElement, canvas: CanvasRenderingContext2D, source: StripSource): () => void {
  const readers = [new BandReader(source.customer), new BandReader(source.aria)] as const;
  const measured = [new Float32Array(BANDS), new Float32Array(BANDS)] as const;
  const drawn = [new Float32Array(BANDS), new Float32Array(BANDS)] as const;

  // Finished columns go on a second canvas used as a loop, so each frame draws only what is new.
  const paper = document.createElement("canvas");
  const paperCanvas = paper.getContext("2d")!;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");

  let startedAt = performance.now();
  let written = 0; // columns written since `startedAt`
  let frame = requestAnimationFrame(draw);

  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const { width, height, scale } = fitCanvas(element);
    const lanes = liveLanes(height, scale);
    const pen = width - Math.round(PEN_FROM_RIGHT * scale);
    if (pen <= 0) return;
    if (paper.width !== pen || paper.height !== height) { // first frame, or the window changed size
      paper.width = pen;
      paper.height = height;
      startedAt = now;
      written = 0;
    }

    readers.forEach((reader, i) => reader.read(measured[i]!));
    const speed = PIXELS_PER_SECOND * scale;
    const due = Math.max(0, Math.floor(((now - startedAt) / 1000) * speed)); // from the clock, so a slow frame loses nothing
    if (due - written > pen) written = due - pen; // the tab was hidden
    const fade = FADE_PER_PIXEL ** (1 / scale);
    for (; written < due; written++) {
      const x = written % pen;
      drawn.forEach((levels, i) => levels.forEach((level, band) => {
        levels[band] = Math.max(measured[i]![band]!, level * fade);
      }));
      if (x === 0 && still.matches) paperCanvas.clearRect(0, 0, pen, height); // start a fresh page
      paperCanvas.clearRect(x, 0, 1, height);
      drawColumn(paperCanvas, x, 1, lanes, drawn[0], drawn[1]);
    }

    canvas.clearRect(0, 0, width, height);
    const head = written % pen;
    // The column shown at the left edge. With reduced motion the page stays put and the pen moves.
    const leftEdge = still.matches ? written - head : written - pen;
    const penX = still.matches ? head : pen;
    if (still.matches) {
      canvas.drawImage(paper, 0, 0);
    } else {
      // The loop's oldest part starts at `head` and its newest part ends there.
      canvas.drawImage(paper, head, 0, pen - head, height, 0, 0, pen - head, height);
      if (head > 0) canvas.drawImage(paper, 0, 0, head, height, pen - head, 0, head, height);
      drawRules(canvas, 0, Math.max(0, pen - written), lanes); // nothing written here yet
    }
    drawRules(canvas, penX, width - penX, lanes);
    canvas.fillStyle = INK.text;
    canvas.fillRect(penX, 0, 1.5 * scale, height);

    for (const gap of source.gaps) {
      if (gap.endsAt < startedAt) continue; // from before the paper was cleared
      const end = ((gap.endsAt - startedAt) / 1000) * speed - leftEdge;
      const start = end - (gap.lengthMs / 1000) * speed;
      if (end > 0 && start < width) drawGap(canvas, start, end, height / 2, scale, gap.lengthMs);
    }
  }

  return () => cancelAnimationFrame(frame);
}

/** Customer |--- 1.1 s ---| Aria, like a measurement on a drawing. */
function drawGap(
  canvas: CanvasRenderingContext2D, start: number, end: number, middle: number, scale: number, lengthMs: number,
): void {
  const line = Math.max(1, Math.round(scale));
  const tick = 6 * scale;
  canvas.font = `600 ${14 * scale}px "Anek Latin Variable"`;
  canvas.textBaseline = "middle";
  const label = seconds(lengthMs);
  const labelWidth = canvas.measureText(label).width;
  const inside = end - start > labelWidth + 28 * scale;

  canvas.fillStyle = INK.text;
  canvas.fillRect(start, middle - tick, line, tick * 2);
  canvas.fillRect(end, middle - tick, line, tick * 2);
  if (inside) {
    const room = (end - start - labelWidth) / 2 - 6 * scale;
    canvas.fillRect(start, middle, room, line);
    canvas.fillRect(end - room, middle, room, line);
  } else {
    canvas.fillRect(start, middle, end - start, line);
  }
  const textY = middle + scale; // the font sits slightly high
  if (inside) {
    canvas.textAlign = "center";
    canvas.fillText(label, (start + end) / 2, textY);
  }
  canvas.fillStyle = INK.customer;
  canvas.textAlign = "right";
  canvas.fillText("Customer", start - 9 * scale, textY);
  canvas.fillStyle = INK.aria;
  canvas.textAlign = "left";
  canvas.fillText(inside ? "Aria" : `Aria, after ${label}`, end + 9 * scale, textY);
}
