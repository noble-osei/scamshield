/**
 * Pure helpers for the shield's handoff, motion ramp, pointer mapping and DPR rule.
 * No three.js / React here, so every rule is unit-tested offline (design.md §7.2).
 */

/** Frames in a row under `READY_FRAME_MS` before the hidden scene may be revealed. */
export const READY_STABLE_FRAMES = 10;
export const READY_FRAME_MS = 20;
/** If the scene is not ready this long after `load`, the poster stays for this page view. */
export const READY_DEADLINE_MS = 2500;
/** Crossfade poster → canvas. */
export const CROSSFADE_MS = 400;
export const CROSSFADE_EASING = 'cubic-bezier(0.22,1,0.36,1)';
/** Idle speed and pointer response ease in from 0 over this long after the reveal. */
export const MOTION_RAMP_MS = 800;
/** Average fps (over `DPR_WINDOW_MS`) under which the render scale drops to 1. */
export const DPR_STEP_DOWN_FPS = 55;
export const DPR_WINDOW_MS = 1000;
export const DPR_MAX = 1.5;
/** Scroll progress under which the poster can stay under the canvas (identical pose). */
const OVERLAY_MAX_SCROLL = 0.02;

export const IDLE_DEG_PER_S = 12;
export const MAX_TILT_DEG = 15;
export const MAX_PARALLAX = 0.12;
/** Pointer damping; ≈120 ms to settle visually. */
export const POINTER_LAMBDA = 8;

export type ReadyGate = { push: (frameMs: number) => boolean };

/**
 * Gates `onReady`: true once `frames` consecutive frame times are under `maxMs`.
 * A slow frame (shader compile, GC, tab switch) restarts the count. Stays true afterwards.
 */
export function createReadyGate(frames = READY_STABLE_FRAMES, maxMs = READY_FRAME_MS): ReadyGate {
  let stable = 0;
  let done = false;
  return {
    push(frameMs) {
      if (done) return true;
      stable = frameMs < maxMs ? stable + 1 : 0;
      if (stable >= frames) done = true;
      return done;
    },
  };
}

/** 0 → 1 smoothstep over `rampMs` since the reveal; 0 before it. */
export function motionRamp(elapsedMs: number, rampMs = MOTION_RAMP_MS): number {
  if (!(elapsedMs > 0)) return 0;
  const t = Math.min(elapsedMs / rampMs, 1);
  return t * t * (3 - 2 * t);
}

/** Render scale to use after an fps window: drops to `min` when under the threshold, never rises. */
export function nextDpr(
  current: number,
  avgFps: number,
  threshold = DPR_STEP_DOWN_FPS,
  min = 1,
): number {
  if (current <= min) return min;
  return avgFps < threshold ? min : current;
}

export function initialDpr(devicePixelRatio: number): number {
  const d = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(d, DPR_MAX);
}

export type Rect = { left: number; top: number; width: number; height: number };

/**
 * Pointer position mapped to [-1, 1] on both axes relative to `rect` (the hero section),
 * centre = 0, y down. null when the pointer is outside the rect (the shield eases to neutral).
 */
export function normalizePointer(
  clientX: number,
  clientY: number,
  rect: Rect,
): { x: number; y: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
  if (Math.abs(nx) > 1 || Math.abs(ny) > 1) return null;
  return { x: nx, y: ny };
}

/**
 * 'overlay': the canvas fades in over an opaque poster (same pose, so no brightness dip), then
 * the poster is removed. 'dissolve': the user already scrolled, so the poses differ and the
 * poster fades out with the canvas instead of lingering beside the rotated shield.
 */
export function revealMode(scrollProgress: number): 'overlay' | 'dissolve' {
  return scrollProgress <= OVERLAY_MAX_SCROLL ? 'overlay' : 'dissolve';
}

export type ReadyDeadline = { markReady: () => void; cancel: () => void };

/**
 * Calls `onExpire` if `markReady` has not been called within `ms`. Starts immediately,
 * so start it at `load` and the budget covers the import, shader compile and warm-up.
 */
export function startReadyDeadline(
  onExpire: () => void,
  ms = READY_DEADLINE_MS,
): ReadyDeadline {
  let settled = false;
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    onExpire();
  }, ms);
  const settle = () => {
    settled = true;
    clearTimeout(timer);
  };
  return { markReady: settle, cancel: settle };
}
