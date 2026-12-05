import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { ConfidencePill } from '../../risk/confidence-pill';
import { RiskBadge } from '../../risk/risk-badge';
import {
  HONEST_CONFIDENCE,
  HONEST_HEADLINE,
  HONEST_LEVELS,
  HONEST_NO_CERTIFY,
} from './sections-content';
import { SectionHeading } from './section-heading';

export function Honest() {
  return (
    <section id="accuracy" aria-labelledby="honest-title" className="py-12 md:py-20">
      <div className="mx-auto grid max-w-content gap-12 px-(--gutter) lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
        <div>
          <SectionHeading id="honest-title" eyebrow="Honest by design">
            {HONEST_HEADLINE}
          </SectionHeading>
          <p className="mt-6 max-w-[44ch] text-body text-text-muted">{HONEST_NO_CERTIFY}</p>
          {/* /accuracy arrives with P7; the page does not exist yet. */}
          <Link
            href="/accuracy"
            className="mt-6 inline-flex items-center gap-2 rounded-control text-body font-medium text-accent"
          >
            See how we test it
            <ArrowRight aria-hidden="true" strokeWidth={1.5} className="size-[18px]" />
          </Link>
        </div>

        <div className="flex flex-col gap-6">
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface-1">
            {HONEST_LEVELS.map((l) => (
              <li
                key={l.level}
                className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:gap-6"
              >
                <span className="whitespace-nowrap sm:w-44 sm:shrink-0">
                  <RiskBadge level={l.level} />
                </span>
                <p className="text-body text-text">{l.body}</p>
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-3 rounded-card border border-border p-5 sm:flex-row sm:items-start sm:gap-6">
            <span className="whitespace-nowrap sm:w-44 sm:shrink-0">
              <ConfidencePill level="medium" />
            </span>
            <p className="text-body text-text-muted">{HONEST_CONFIDENCE}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
