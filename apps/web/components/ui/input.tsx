import type { InputHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

export function Input({
  className,
  type = 'text',
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type={type}
      className={cn(
        'w-full rounded-control border border-border bg-surface-1 px-3 text-body text-text shadow-(--inset-highlight) transition-colors duration-[180ms] placeholder:font-mono placeholder:text-text-muted hover:border-border-strong focus-visible:border-accent disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-risk-high h-11',
        className,
      )}
      {...props}
    />
  );
}
