import { RiskBadge } from '../../risk/risk-badge';
import { Badge } from '../../ui/badge';
import styles from './sections.module.css';

/* Tiny CSS micro-demos for the bento tiles. Decorative: hidden from assistive tech, since the
 * tile's heading and sentence already say everything. */

const frame = 'rounded-card border border-border bg-bg p-3';

export function MessageDemo() {
  return (
    <div aria-hidden="true" data-demo className={frame}>
      <p className="font-mono text-code text-text">
        Your bank needs your <span className={styles.mark}>one-time code</span> to stop a payment.
      </p>
    </div>
  );
}

function Node({ children, d, tone = '' }: { children: string; d: string; tone?: string }) {
  return (
    <span
      className={`${styles.node} rounded-md border border-border bg-surface-2 px-2 py-1 font-mono text-small text-text ${tone}`}
      style={{ ['--d' as string]: d }}
    >
      {children}
    </span>
  );
}

export function LinkDemo() {
  return (
    <div aria-hidden="true" data-demo className={`${frame} flex flex-col gap-2`}>
      <Node d="0s">ex.link/a1</Node>
      <span className="ml-3 h-3 w-px bg-border-strong" />
      <Node d="0.6s">redirects here</Node>
      <span className="ml-3 h-3 w-px bg-border-strong" />
      <Node d="1.2s">parcelgo-redelivery.help</Node>
      <span
        className={`${styles.node} text-small text-risk-suspicious`}
        style={{ ['--d' as string]: '1.8s' }}
      >
        Registered 3 days ago
      </span>
    </div>
  );
}

export function ScreenshotDemo() {
  return (
    <div aria-hidden="true" data-demo className={`${frame} relative h-28 overflow-hidden`}>
      <div className="flex flex-col gap-2">
        <span className="h-2 w-3/4 rounded-sm bg-surface-2" />
        <span className="relative h-2 w-full rounded-sm bg-surface-2">
          <span
            className={`${styles.box} absolute -inset-x-1 -inset-y-1 rounded-sm border-2 border-risk-suspicious`}
          />
        </span>
        <span className="h-2 w-2/3 rounded-sm bg-surface-2" />
        <span className="h-2 w-5/6 rounded-sm bg-surface-2" />
      </div>
      <span
        className={`${styles.scan} absolute inset-x-0 h-0.5 bg-accent`}
        style={{ boxShadow: '0 0 12px var(--accent)' }}
      />
    </div>
  );
}

export function JobDemo() {
  return (
    <div aria-hidden="true" data-demo className={`${frame} flex flex-col gap-3`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-small text-text">Pay a $50 registration fee</span>
        <span className={styles.pill} style={{ ['--d' as string]: '0.3s' }}>
          <RiskBadge level="suspicious" size="sm" />
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-small text-text">$4,000 a week, no experience</span>
        <span className={styles.pill} style={{ ['--d' as string]: '1s' }}>
          <Badge>Unverifiable</Badge>
        </span>
      </div>
    </div>
  );
}

export function InvestmentDemo() {
  const heights = ['h-6', 'h-9', 'h-12', 'h-16', 'h-20'];
  return (
    <div aria-hidden="true" data-demo className={`${frame} flex items-end gap-4`}>
      <div className="flex h-20 items-end gap-1.5">
        {heights.map((h, i) => (
          <span
            key={h}
            className={`${styles.bar} w-3 rounded-sm bg-border-strong ${h}`}
            style={{ ['--d' as string]: `${i * 0.12}s` }}
          />
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <span className="font-mono text-code text-text">40% back every month</span>
        <span className={styles.pill} style={{ ['--d' as string]: '1.1s' }}>
          <RiskBadge level="suspicious" size="sm" />
        </span>
      </div>
    </div>
  );
}
