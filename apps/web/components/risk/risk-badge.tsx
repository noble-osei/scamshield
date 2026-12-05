import { OctagonAlert, Shield, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

export type RiskLevel = 'low' | 'suspicious' | 'high';

/** Exact user-facing labels (product rule: risk wording only, never a clean bill of health). */
export const RISK_LABEL: Record<RiskLevel, string> = {
  low: 'Low risk',
  suspicious: 'Suspicious',
  high: 'High risk',
};

// Three different silhouettes, so level is readable without colour.
const RISK_ICON: Record<RiskLevel, LucideIcon> = {
  low: Shield,
  suspicious: TriangleAlert,
  high: OctagonAlert,
};

const RISK_STYLE: Record<RiskLevel, string> = {
  low: 'border-[color-mix(in_srgb,var(--risk-low)_35%,transparent)] bg-[color-mix(in_srgb,var(--risk-low)_12%,transparent)] text-risk-low',
  suspicious:
    'border-[color-mix(in_srgb,var(--risk-suspicious)_35%,transparent)] bg-[color-mix(in_srgb,var(--risk-suspicious)_12%,transparent)] text-risk-suspicious',
  high: 'border-[color-mix(in_srgb,var(--risk-high)_35%,transparent)] bg-[color-mix(in_srgb,var(--risk-high)_12%,transparent)] text-risk-high',
};

type RiskBadgeProps = { level: RiskLevel; size?: 'sm' | 'md'; className?: string };

export function RiskBadge({ level, size = 'md', className }: RiskBadgeProps) {
  const Icon = RISK_ICON[level];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border font-medium',
        size === 'sm' ? 'h-6 px-2 text-small' : 'h-8 px-3 text-body',
        RISK_STYLE[level],
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        strokeWidth={1.5}
        className={size === 'sm' ? 'size-4' : 'size-[18px]'}
      />
      {RISK_LABEL[level]}
    </span>
  );
}
