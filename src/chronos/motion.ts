// Motion: the reader's preference, and momentum for d3-zoom. Ported from
// Biblia Chronos (src/lib/motion.ts and src/lib/inertia.ts,
// jamers99/biblia-chronos, MIT).

import { zoomTransform, type ZoomBehavior } from "d3-zoom";
import { select } from "d3-selection";

export const reducedMotion = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

// An animation's duration, or 0 under reduced motion.
export const ms = (duration: number) => (reducedMotion() ? 0 : duration);

const SAMPLE_MS = 80; // velocity is measured over the end of the gesture
const FRICTION = 0.95; // share of velocity kept per 16 ms frame
const MIN_SPEED = 0.03; // px/ms: slower than this, stop (or don't start)

// After a drag or swipe, the view keeps gliding and eases to a stop, like a
// native scroll view. Only pans glide; pinches and wheel zooms don't. Attach
// to a zoom behavior already called on `element`. Returns a way to stop it.
export function addInertia<E extends Element>(
  behavior: ZoomBehavior<E, unknown>,
  element: E,
  axes: "x" | "xy"
): () => void {
  if (reducedMotion()) return () => {};
  let samples: { t: number; x: number; y: number; k: number }[] = [];
  let frame = 0;

  // Programmatic moves (including the glide itself) have no sourceEvent; only
  // the reader's own gestures start, feed, or stop a glide.
  behavior
    .on("start.inertia", (e) => {
      if (!e.sourceEvent) return;
      cancelAnimationFrame(frame);
      samples = [];
    })
    .on("zoom.inertia", (e) => {
      if (!e.sourceEvent) return;
      const now = performance.now();
      const { x, y, k } = e.transform;
      samples = [
        ...samples.filter((s) => now - s.t < SAMPLE_MS),
        { t: now, x, y, k },
      ];
    })
    .on("end.inertia", (e) => {
      if (!e.sourceEvent || samples.length < 2) return;
      const first = samples[0]!;
      const last = samples[samples.length - 1]!;
      // A zoom gesture, or a finger that stopped before lifting: no glide.
      if (first.k !== last.k || performance.now() - last.t > 50) return;
      const dt = Math.max(1, last.t - first.t);
      let vx = (last.x - first.x) / dt;
      let vy = axes === "x" ? 0 : (last.y - first.y) / dt;
      let then = performance.now();

      const glide = (now: number) => {
        const elapsed = now - then;
        then = now;
        const k = zoomTransform(element).k;
        behavior.translateBy(
          select(element),
          (vx * elapsed) / k,
          (vy * elapsed) / k
        );
        const decay = FRICTION ** (elapsed / 16);
        vx *= decay;
        vy *= decay;
        if (Math.hypot(vx, vy) > MIN_SPEED)
          frame = requestAnimationFrame(glide);
      };
      if (Math.hypot(vx, vy) > MIN_SPEED * 3) {
        frame = requestAnimationFrame(glide);
      }
    });
  return () => cancelAnimationFrame(frame);
}
