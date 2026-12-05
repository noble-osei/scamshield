import { LOGO_PATH, LOGO_VIEWBOX } from '../brand/logo-path';

/**
 * Placeholder for the hero shield (B5 swaps in `public/hero/shield-poster.avif`
 * and the 3D scene). Token-based, decorative only.
 */
export function ShieldSlot() {
  return (
    <div
      aria-hidden="true"
      data-hero-forward
      className="pointer-events-none relative mx-auto aspect-square w-full max-w-[420px]"
    >
      <div className="absolute inset-[-20%] bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--accent)_14%,transparent),transparent)]" />
      <svg viewBox={LOGO_VIEWBOX} className="relative size-full" fill="none">
        <defs>
          <linearGradient id="shield-fill" x1="0.15" y1="0" x2="0.85" y2="1">
            <stop offset="0" stopColor="var(--accent)" stopOpacity="0.28" />
            <stop offset="0.55" stopColor="var(--accent)" stopOpacity="0.06" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0.14" />
          </linearGradient>
        </defs>
        <path
          d={LOGO_PATH}
          fill="url(#shield-fill)"
          stroke="var(--accent)"
          strokeOpacity="0.45"
          strokeWidth="0.18"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
