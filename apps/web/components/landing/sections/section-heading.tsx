import type { ReactNode } from 'react';

/** Eyebrow + serif H2. The H2 carries data-h2 so SectionsMotion can blur it in. */
export function SectionHeading({
  id,
  eyebrow,
  children,
  className = '',
  titleClassName = '',
}: {
  id: string;
  eyebrow: string;
  children: ReactNode;
  className?: string;
  titleClassName?: string;
}) {
  return (
    <div className={className}>
      <p className="mb-4 text-small font-medium uppercase tracking-[0.08em] text-text-muted">
        {eyebrow}
      </p>
      <h2 id={id} data-h2 className={`font-serif text-h2 ${titleClassName}`}>
        {children}
      </h2>
    </div>
  );
}
