import { useEffect, useRef, type RefObject } from "react";
import { fitCanvas } from "./drawing.ts";

type Draw = (canvas: CanvasRenderingContext2D, size: { width: number; height: number; scale: number }) => void;

/** Draws a still picture on a canvas, and again whenever the canvas changes size or `key` changes. */
export function useDrawing(draw: Draw, key: unknown): RefObject<HTMLCanvasElement | null> {
  const element = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = element.current;
    const canvas = target?.getContext("2d");
    if (!target || !canvas) return;
    const redraw = () => {
      const size = fitCanvas(target);
      canvas.clearRect(0, 0, size.width, size.height);
      draw(canvas, size);
    };
    const observer = new ResizeObserver(redraw); // also fires once at the start
    observer.observe(target);
    return () => observer.disconnect();
    // `draw` is a new function on every render, so `key` says when the picture really changed.
  }, [key]);
  return element;
}
