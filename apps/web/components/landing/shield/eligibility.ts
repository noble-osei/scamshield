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

/**
 * 3D only on capable desktop-class devices. Everyone else (mobile, tablet single-column
 * layout, reduced motion, <=4 cores, data saver, no WebGL) gets the static poster forever.
 */
export function shouldRender3D(env: ShieldEnv): boolean {
  if (env.width < SHIELD_MIN_WIDTH) return false;
  if (env.reducedMotion) return false;
  if (env.cores !== undefined && env.cores <= 4) return false;
  if (env.saveData) return false;
  return env.webgl;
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
