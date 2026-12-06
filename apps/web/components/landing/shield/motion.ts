/**
 * Pure helpers for the shield's handoff, motion ramp, pointer mapping and DPR rule.
 * No three.js / React here, so every rule is unit-tested offline (design.md §7.2).
 */

/** Frames in a row under `READY_FRAME_MS` before the hidden scene may be revealed. */
export const READY_STABLE_FRAMES = 10;
export const READY_FRAME_MS = 20;
/**
 * If the scene is not ready this long after its import started (counting only time the hero is
 * on-screen), the poster stays for this page view. The poster is live, so a takeover is no pop.
 */
export const READY_DEADLINE_MS = 8000;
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

/** Camera shared by the scene and the CSS poster so the two project identically at rest. */
export const CAMERA_Z = 6.3;
export const CAMERA_FOV_DEG = 32;
/** World units visible from top to bottom at the shield's depth (the hero box is square). */
export const VIEW_HEIGHT_UNITS = 2 * CAMERA_Z * Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);
/** Gentle float: amplitude in world units and angular rate in rad/s (same for poster and scene). */
export const FLOAT_AMPLITUDE = 0.07;
export const FLOAT_RATE = 1.1;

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

export type DprWindow = { frames: number; ms: number };
/** A frame gap longer than this restarts the fps window (tab hidden, scene paused). */
export const DPR_GAP_RESET_S = 0.25;

/**
 * Feeds one frame into the fps window. `deltaS` must be the TRUE time since the last frame: the
 * 100 ms cap used for motion integration must not be applied here, or a 200 ms stall would count
 * as 100 ms and a long gap would never restart the window. Returns the average fps once a full
 * window (`windowMs`) has been collected, else null.
 */
export function stepDprWindow(
  win: DprWindow,
  deltaS: number,
  windowMs = DPR_WINDOW_MS,
): number | null {
  if (deltaS > DPR_GAP_RESET_S) {
    win.frames = 0;
    win.ms = 0;
    return null;
  }
  win.frames += 1;
  win.ms += deltaS * 1000;
  if (win.ms < windowMs) return null;
  const fps = (win.frames * 1000) / win.ms;
  win.frames = 0;
  win.ms = 0;
  return fps;
}

/** Longest step the scene's motion integrates in one frame (idle spin, reveal timer). */
export const MAX_MOTION_STEP_S = 0.1;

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

export type ReadyDeadline = {
  markReady: () => void;
  cancel: () => void;
  /** Stop the clock (hero off-screen): the remaining budget is kept. */
  pause: () => void;
  resume: () => void;
};

/**
 * Calls `onExpire` if `markReady` has not been called within `ms` of on-screen time. Starts
 * immediately, so start it when the import starts: the budget covers the download, shader
 * compile and warm-up. `pause`/`resume` keep the remaining budget while the hero is off-screen.
 */
export function startReadyDeadline(onExpire: () => void, ms = READY_DEADLINE_MS): ReadyDeadline {
  let settled = false;
  let remaining = ms;
  let startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    startedAt = Date.now();
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      onExpire();
    }, remaining);
  };
  const disarm = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const settle = () => {
    settled = true;
    disarm();
  };
  arm();
  return {
    markReady: settle,
    cancel: settle,
    pause() {
      if (settled || timer === undefined) return;
      disarm();
      remaining = Math.max(0, remaining - (Date.now() - startedAt));
    },
    resume() {
      if (settled || timer !== undefined) return;
      arm();
    },
  };
}

/**
 * Pointer/float state shared by the CSS poster and the 3D scene, so the handoff has no jump:
 * the poster and the (hidden, then revealed) scene both render from this one object.
 */
export type MotionState = {
  /** Tilt about X / Y in radians. */
  tiltX: number;
  tiltY: number;
  /** Positional parallax toward the cursor, world units (y down, like the pointer). */
  px: number;
  py: number;
  /** Seconds of float time. */
  floatT: number;
};

export function createMotionState(): MotionState {
  return { tiltX: 0, tiltY: 0, px: 0, py: 0, floatT: 0 };
}

const damp = (from: number, to: number, lambda: number, dt: number) =>
  to + (from - to) * Math.exp(-lambda * dt);

/** Advance the shared state by `dtSeconds` toward `target` (normalised pointer, null = neutral). */
export function stepMotion(
  state: MotionState,
  dtSeconds: number,
  target: { x: number; y: number } | null,
): void {
  const dt = Math.min(Math.max(dtSeconds, 0), 0.1);
  const tx = target?.x ?? 0;
  const ty = target?.y ?? 0;
  const maxTilt = (MAX_TILT_DEG * Math.PI) / 180;
  state.tiltX = damp(state.tiltX, ty * maxTilt, POINTER_LAMBDA, dt);
  state.tiltY = damp(state.tiltY, tx * maxTilt, POINTER_LAMBDA, dt);
  state.px = damp(state.px, tx * MAX_PARALLAX, POINTER_LAMBDA, dt);
  state.py = damp(state.py, ty * MAX_PARALLAX, POINTER_LAMBDA, dt);
  state.floatT += dt;
}

/** Vertical float offset (world units, y up) at the state's float time. 0 at t = 0. */
export function floatOffset(floatT: number): number {
  return Math.sin(floatT * FLOAT_RATE) * FLOAT_AMPLITUDE;
}

/**
 * CSS transform that puts the flat poster where the scene's shield is for `state`
 * (`boxPx` = the square hero box). Identity at rest, so the first paint is the poster as captured.
 */
export function posterTransform(state: MotionState, boxPx: number): string {
  const unitPct = 100 / VIEW_HEIGHT_UNITS;
  const x = state.px * unitPct;
  const y = -(-state.py + floatOffset(state.floatT)) * unitPct;
  const deg = 180 / Math.PI;
  // Three's +X rotation tips the top toward the viewer; CSS's tips it away, so X is negated.
  const persp = Math.max(boxPx, 1) * (CAMERA_Z / VIEW_HEIGHT_UNITS);
  return `perspective(${persp.toFixed(1)}px) translate(${x.toFixed(3)}%, ${y.toFixed(3)}%) rotateX(${(-state.tiltX * deg).toFixed(3)}deg) rotateY(${(state.tiltY * deg).toFixed(3)}deg)`;
}
