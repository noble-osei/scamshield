import { LOGO_PATH, LOGO_VIEWBOX } from './logo-path';

type MarkProps = { size?: number; className?: string };

export function LogoMark({ size = 24, className }: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={LOGO_VIEWBOX}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d={LOGO_PATH} />
    </svg>
  );
}

type LogoProps = { className?: string; markSize?: number };

/** Shield glyph + "ScamShield" wordmark (Geist Medium, -0.02em). */
export function Logo({ className = '', markSize = 24 }: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LogoMark size={markSize} className="text-accent" />
      <span className="font-medium tracking-[-0.02em] text-text">ScamShield</span>
    </span>
  );
}
