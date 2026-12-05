import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

type ChipProps = ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean };

/** Toggle chip (category, region...). Pills are allowed for chips only (design.md §6). */
export function Chip({ className, selected = false, type = 'button', ...props }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        'inline-flex h-8 items-center gap-2 rounded-full border px-3 text-small font-medium transition-colors duration-[180ms] ease-out disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4',
        selected
          ? 'border-accent bg-surface-2 text-text'
          : 'border-border bg-surface-1 text-text-muted hover:border-border-strong hover:text-text',
        className,
      )}
      {...props}
    />
  );
}
