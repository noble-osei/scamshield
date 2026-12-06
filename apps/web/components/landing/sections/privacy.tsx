import { Check } from 'lucide-react';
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
          {/* "Read the full privacy page" is hidden until the /privacy page exists (P5). */}
        </div>
      </div>
    </section>
  );
}
