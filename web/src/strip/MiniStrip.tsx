import { drawColumn, drawRules, layOutLanes } from "./drawing.ts";
import { fromBase64, levelAt, OVERVIEW_COLUMNS } from "./recorder.ts";
import { useDrawing } from "./useDrawing.ts";

const LINES = 4;

/** The whole call in a small picture for Call history: who spoke, when, and for how long. */
export function MiniStrip({ overview }: { overview: string | null }) {
  const element = useDrawing((canvas, { width, height, scale }) => {
    const lanes = layOutLanes(height, 3 * scale, 0, LINES, 0.5 * scale);
    if (!overview) return drawRules(canvas, 0, width, lanes);
    const bytes = fromBase64(overview);
    for (let x = 0; x < width; x++) {
      const loudness = (lane: number) =>
        new Array<number>(LINES).fill(levelAt(bytes, 2, (x * OVERVIEW_COLUMNS) / width, lane));
      drawColumn(canvas, x, 1, lanes, loudness(0), loudness(1));
    }
  }, overview);
  return <canvas ref={element} className="mini-strip" aria-hidden="true" />;
}
