import { normalizePointer, posterTransform, stepMotion, type MotionState } from './motion';

export type HeroMotion = {
  /** Re-evaluate eligibility (resize, reduced-motion change, frame-rate fallback). */
  refresh: () => void;
  stop: () => void;
};

type Options = {
  state: MotionState;
  /** Square hero box (sizes the CSS perspective). */
  box: HTMLElement;
  /** The poster image; its transform follows `state` while this runs. */
  poster: HTMLElement;
  /** True while the device may run the live motion (desktop, motion allowed, not low-power). */
  isEligible: () => boolean;
  /** False while the hero is off-screen or the tab is hidden: no stepping, no pointer work. */
  isActive: () => boolean;
};

/**
 * Drives the poster with the same float and pointer tilt as the 3D scene, from first paint, so
 * the poster is never frozen. The scene reads the same `state`, so the handoff has no jump.
 * Runs a tiny rAF loop (no three.js); does nothing when ineligible or inactive.
 */
export function startHeroMotion(opts: Options): HeroMotion {
  const { state, box, poster } = opts;
  let eligible = opts.isEligible();
  let pointer: { x: number; y: number } | null = null;
  let hero: HTMLElement | null = null;
  let last = 0;
  let raf = 0;
  let stopped = false;
  let size = box.clientHeight;

  const clear = () => {
    poster.style.transform = '';
    poster.style.willChange = '';
  };
  const onMove = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
  };
  const onLeave = () => {
    pointer = null;
  };
  const refresh = () => {
    const was = eligible;
    eligible = opts.isEligible();
    if (was && !eligible) {
      Object.assign(state, { tiltX: 0, tiltY: 0, px: 0, py: 0 });
      clear();
    }
    if (!was && eligible) poster.style.willChange = 'transform';
  };

  const tick = (now: number) => {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    const dt = last ? (now - last) / 1000 : 0;
    last = now;
    if (!eligible || document.hidden || !opts.isActive()) return;
    hero ??= document.querySelector<HTMLElement>('[data-hero]');
    const rect = hero?.getBoundingClientRect();
    const target = pointer && rect ? normalizePointer(pointer.x, pointer.y, rect) : null;
    stepMotion(state, dt, target);
    poster.style.transform = posterTransform(state, size);
  };

  const ro =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(() => {
          size = box.clientHeight;
        });
  ro?.observe(box);
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  window.addEventListener('blur', onLeave);
  window.addEventListener('resize', refresh);
  motionQuery.addEventListener('change', refresh);
  if (eligible) poster.style.willChange = 'transform';
  raf = requestAnimationFrame(tick);

  return {
    refresh,
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
      window.removeEventListener('resize', refresh);
      motionQuery.removeEventListener('change', refresh);
      clear();
    },
  };
}
