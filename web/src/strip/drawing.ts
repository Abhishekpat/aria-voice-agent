// How the voice strip looks. The live strip, the full-call strip and the small one in
// Call history all draw with these, so they always match.
// Two groups of ruled lines: customer above, Aria below. Silence is a hairline.
// Voice swells the line, the way banknote engraving makes tone from line width.

export const INK = { customer: "#1C3F9E", aria: "#17603A", text: "#16191B" } as const;

export interface Lanes {
  lines: number;
  /** Distance between two lines. */
  pitch: number;
  /** Middle of the top line in each lane. */
  customerTop: number;
  ariaTop: number;
  hairline: number;
}

/** Fits two lanes into `height`, leaving `gap` between them. All in canvas pixels. */
export function layOutLanes(height: number, gap: number, margin: number, lines: number, hairline: number): Lanes {
  const pitch = (height / 2 - gap / 2 - margin) / lines;
  return { lines, pitch, hairline, customerTop: margin + pitch / 2, ariaTop: height / 2 + gap / 2 + pitch / 2 };
}

/** The empty ruled paper. */
export function drawRules(canvas: CanvasRenderingContext2D, x: number, width: number, lanes: Lanes): void {
  for (const [top, ink] of [[lanes.customerTop, INK.customer], [lanes.ariaTop, INK.aria]] as const) {
    canvas.fillStyle = ink;
    for (let line = 0; line < lanes.lines; line++) {
      canvas.fillRect(x, top + line * lanes.pitch - lanes.hairline / 2, width, lanes.hairline);
    }
  }
}

/** One moment in time. `levels` are 0 to 1, low pitch first, and low pitch is drawn at the bottom. */
export function drawColumn(
  canvas: CanvasRenderingContext2D, x: number, width: number, lanes: Lanes,
  customer: ArrayLike<number>, aria: ArrayLike<number>,
): void {
  drawLane(canvas, x, width, lanes, lanes.customerTop, INK.customer, customer);
  drawLane(canvas, x, width, lanes, lanes.ariaTop, INK.aria, aria);
}

function drawLane(
  canvas: CanvasRenderingContext2D, x: number, width: number, lanes: Lanes,
  top: number, ink: string, levels: ArrayLike<number>,
): void {
  canvas.fillStyle = ink;
  for (let line = 0; line < lanes.lines; line++) {
    const level = levels[lanes.lines - 1 - line] ?? 0;
    // The power keeps quiet sounds thin, so words stand out from room noise.
    const thickness = lanes.hairline + level ** 1.7 * (lanes.pitch - lanes.hairline);
    canvas.fillRect(x, top + line * lanes.pitch - thickness / 2, width, thickness);
  }
}

/** Matches the canvas to its size on screen and to the display's pixel density. */
export function fitCanvas(element: HTMLCanvasElement): { width: number; height: number; scale: number } {
  const scale = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(element.clientWidth * scale));
  const height = Math.max(1, Math.round(element.clientHeight * scale));
  if (element.width !== width) element.width = width;
  if (element.height !== height) element.height = height;
  return { width, height, scale };
}
