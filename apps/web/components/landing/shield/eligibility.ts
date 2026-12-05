export type ShieldEnv = {
  /** Viewport width in CSS px. */
  width: number;
  reducedMotion: boolean;
  /** navigator.hardwareConcurrency (undefined when the browser hides it). */
  cores: number | undefined;
  /** navigator.connection.saveData */
  saveData: boolean | undefined;
  webgl: boolean;
};

/** Matches the hero's two-column breakpoint (Tailwind `lg`). */
export const SHIELD_MIN_WIDTH = 1024;

/** "Low-power" = this many logical cores or fewer. 4-thread laptops (2020 MacBook Air) are fine. */
export const LOW_POWER_MAX_CORES = 2;

export type ShieldRule =
  'narrow-viewport' | 'reduced-motion' | 'low-power-cores' | 'save-data' | 'no-webgl2' | 'eligible';

export type ShieldDecision = { render3D: boolean; rule: ShieldRule };

/**
 * 3D only on capable desktop-class devices. Everyone else (mobile, tablet single-column
 * layout, reduced motion, <=2 cores, data saver, no WebGL2) gets the static poster. A runtime
 * frame-rate guard (fps-guard.ts) catches slow devices that pass these static checks.
 */
export function decideShield(env: ShieldEnv): ShieldDecision {
  if (env.width < SHIELD_MIN_WIDTH) return { render3D: false, rule: 'narrow-viewport' };
  if (env.reducedMotion) return { render3D: false, rule: 'reduced-motion' };
  if (env.cores !== undefined && env.cores <= LOW_POWER_MAX_CORES) {
    return { render3D: false, rule: 'low-power-cores' };
  }
  if (env.saveData) return { render3D: false, rule: 'save-data' };
  if (!env.webgl) return { render3D: false, rule: 'no-webgl2' };
  return { render3D: true, rule: 'eligible' };
}

export function shouldRender3D(env: ShieldEnv): boolean {
  return decideShield(env).render3D;
}

type NavigatorWithConnection = Navigator & { connection?: { saveData?: boolean } };

export function detectShieldEnv(): ShieldEnv {
  const nav = navigator as NavigatorWithConnection;
  let webgl = false;
  try {
    webgl = !!document.createElement('canvas').getContext('webgl2');
  } catch {
    webgl = false;
  }
  return {
    width: window.innerWidth,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    cores: nav.hardwareConcurrency,
    saveData: nav.connection?.saveData,
    webgl,
  };
}
