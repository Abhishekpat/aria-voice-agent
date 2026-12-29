import { clock } from "../lib/format.ts";
import { BANDS } from "./bands.ts";
import { drawColumn, drawRules, layOutLanes } from "./drawing.ts";
import { BYTES_PER_COLUMN, COLUMN_MS, levelAt } from "./recorder.ts";
import { useDrawing } from "./useDrawing.ts";

interface Props {
  strip: Uint8Array;
  atMs: number;
  onSeek: (ms: number) => void;
}

/** The saved strip of a whole call. Click it, or use the arrow keys, to move through the transcript. */
export function FullStrip({ strip, atMs, onSeek }: Props) {
  const columns = Math.floor(strip.length / BYTES_PER_COLUMN);
  const lengthMs = columns * COLUMN_MS;

  const element = useDrawing((canvas, { width, height, scale }) => {
    const lanes = layOutLanes(height, 10 * scale, 6 * scale, BANDS, 0.5 * scale);
    if (columns === 0) return drawRules(canvas, 0, width, lanes);
    const levels = new Float32Array(BYTES_PER_COLUMN);
    for (let x = 0; x < width; x++) {
      const from = (x * columns) / width;
      const to = ((x + 1) * columns) / width;
      for (let i = 0; i < BYTES_PER_COLUMN; i++) {
        levels[i] = levelAt(strip, BYTES_PER_COLUMN, from, i);
        // In a long call several columns land on one pixel. Keep the loudest, so short words survive.
        for (let column = Math.ceil(from); column < to; column++) {
          levels[i] = Math.max(levels[i]!, levelAt(strip, BYTES_PER_COLUMN, column, i));
        }
      }
      drawColumn(canvas, x, 1, lanes, levels.subarray(0, BANDS), levels.subarray(BANDS));
    }
  }, strip);

  return (
    <div className="full-strip">
      <canvas ref={element} aria-hidden="true" />
      {/* A real slider laid over the picture, so mouse, touch and keyboard all work. */}
      <input
        type="range" min={0} max={lengthMs} step={500} value={Math.min(atMs, lengthMs)}
        aria-label="Move through the call" aria-valuetext={clock(atMs)}
        onChange={(event) => onSeek(Number(event.target.value))}
      />
    </div>
  );
}
