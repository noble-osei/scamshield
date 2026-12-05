import type { RiskLevel } from '@scamshield/core';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

const STYLE: Record<RiskLevel, string> = {
  low: 'bg-(--evidence-bg-low) decoration-risk-low',
  suspicious: 'bg-(--evidence-bg-suspicious) decoration-risk-suspicious',
  high: 'bg-(--evidence-bg) decoration-risk-high',
};

/** Highlight behind quoted red-flag text, in the colour of the flag's severity. */
export function EvidenceMark({
  severity,
  children,
  className,
}: {
  severity: RiskLevel;
  children: ReactNode;
  className?: string;
}) {
  return (
    <mark
      className={cn(
        'rounded-[4px] px-1 py-0.5 text-text underline decoration-2 underline-offset-4',
        STYLE[severity],
        className,
      )}
    >
      {children}
    </mark>
  );
}
