import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

/** Neutral label badge. Risk is NEVER shown with this: use <RiskBadge />. */
export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2 text-small font-medium text-text-muted [&_svg]:size-3.5',
        className,
      )}
      {...props}
    />
  );
}
