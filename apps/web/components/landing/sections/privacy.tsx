import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import { PRIVACY_BULLETS } from './sections-content';
import { SectionHeading } from './section-heading';

export function Privacy() {
  return (
    <section id="privacy" aria-labelledby="privacy-title" className="py-12 md:py-20">
      <div className="mx-auto grid max-w-content gap-10 px-(--gutter) lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
        <SectionHeading id="privacy-title" eyebrow="Privacy promise">
          What happens to what you paste.
        </SectionHeading>
        <div>
          <ul className="flex flex-col gap-5">
            {PRIVACY_BULLETS.map((b) => (
              <li key={b} className="flex gap-4 text-body text-text">
                <Check
                  aria-hidden="true"
                  strokeWidth={1.5}
                  className="mt-1 size-5 shrink-0 text-text-muted"
                />
                {b}
              </li>
            ))}
          </ul>
          {/* /privacy arrives with P5; the page does not exist yet. */}
          <Link
            href="/privacy"
            className="mt-8 inline-flex items-center gap-2 rounded-control text-body font-medium text-accent"
          >
            Read the full privacy page
            <ArrowRight aria-hidden="true" strokeWidth={1.5} className="size-[18px]" />
          </Link>
        </div>
      </div>
    </section>
  );
}
