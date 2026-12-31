import { useEffect, useRef } from 'react';
import { startChrome } from './chrome';
import type { ChromeHandle } from './chrome';

export type ChromeObjectProps = {
  className?: string;
  /** Blob centre across the canvas: 0 is the left edge, 1 the right. Default 0.60. */
  cx?: number;
  /** Blob centre up the canvas, measured from the BOTTOM: 0 is the bottom edge, 1 the top. Default 0.40. */
  cy?: number;
  /** Size multiplier. At 1 the blob is about as tall as the canvas. Default 1. */
  scale?: number;
  /** Quiet zone: reflections ease off toward the upper left of the canvas so a
      headline laid over the blob stays readable. true (default), false, or a
      strength from 0 to 1. */
  mask?: boolean | number;
  /** The green drop that comes in and sinks. The home hero only. */
  drop?: boolean;
  /** Hold one still frame instead of animating, for a pause-motion control. Default false. */
  paused?: boolean;
};

/* ChromeObject: the signature liquid-metal blob (Agenciy form, X Layer mono).
   Dark chrome on the dark theme, polished silver on the light one. It follows
   the theme by itself; the props only place it. */
export function ChromeObject({ className, cx = 0.6, cy = 0.4, scale = 1, mask = true, drop = false, paused = false }: ChromeObjectProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const handle = useRef<ChromeHandle | null>(null);

  // start once; later prop changes go through the handle so WebGL is not rebuilt
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const h = startChrome(canvas, { cx, cy, scale, mask, drop, paused });
    handle.current = h;
    return () => { handle.current = null; h.destroy(); };
  }, []);

  useEffect(() => {
    handle.current?.set({ cx, cy, scale, mask, paused });
  }, [cx, cy, scale, mask, paused]);

  return <canvas ref={ref} className={className || 'chrome'} aria-hidden="true" />;
}
