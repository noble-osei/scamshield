import { SignalHigh, SignalLow, SignalMedium, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

export type Confidence = 'low' | 'medium' | 'high';

const LABEL: Record<Confidence, string> = {
  low: 'Low confidence',
  medium: 'Medium confidence',
  high: 'High confidence',
};

const ICON: Record<Confidence, LucideIcon> = {
  low: SignalLow,
  medium: SignalMedium,
  high: SignalHigh,
};

/** Neutral on purpose: colour is reserved for risk. */
export function ConfidencePill({ level, className }: { level: Confidence; className?: string }) {
  const Icon = ICON[level];
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-full border border-border-strong bg-surface-2 px-2.5 text-small font-medium text-text-muted',
        className,
      )}
    >
      <Icon aria-hidden="true" strokeWidth={1.5} className="size-4" />
      {LABEL[level]}
    </span>
  );
}
