import Link from 'next/link';
import { ArrowRight, Clock, Link2, Wallet, type LucideIcon } from 'lucide-react';
import { ConfidencePill } from '../../risk/confidence-pill';
import { RiskBadge } from '../../risk/risk-badge';
import { Button } from '../../ui/button';
import { CARDS, LINK_FAKE, LINK_REAL, RESULT, type MarkKey } from './anatomy-content';
import styles from './anatomy.module.css';
import { PhoneMock } from './phone-mock';

const ICON: Record<MarkKey, LucideIcon> = { time: Clock, fee: Wallet, link: Link2 };

export function Anatomy() {
  return (
    <section
      id="anatomy"
      data-anatomy
      aria-labelledby="anatomy-title"
      className={`${styles.root} relative py-24 md:py-32`}
    >
      <div className="mx-auto grid max-w-content items-center gap-12 px-(--gutter) [@media(min-width:1024px)_and_(min-height:560px)]:grid-cols-[0.8fr_1.2fr] [@media(min-width:1024px)_and_(min-height:560px)]:gap-20">
        <PhoneMock />

        <div>
          <div data-intro>
            <p className="mb-4 text-small font-medium uppercase tracking-[0.08em] text-text-muted">
              Anatomy of a scam
            </p>
            <h2 id="anatomy-title" data-h2 className="mb-10 font-serif text-h2">
              Looks routine, right?
            </h2>
          </div>

          <div className={`${styles.stack} flex flex-col gap-6`}>
            <ul data-cards className="flex flex-col gap-3">
              {CARDS.map((c) => {
                const Icon = ICON[c.mark];
                return (
                  <li key={c.mark} data-card={c.mark} className="elevated rounded-card p-4">
                    <div className="flex items-start gap-3">
                      <Icon
                        aria-hidden="true"
                        strokeWidth={1.5}
                        className={`mt-0.5 size-5 shrink-0 ${
                          c.severity === 'high' ? 'text-risk-high' : 'text-risk-suspicious'
                        }`}
                      />
                      <div className="min-w-0">
                        <h3 className="text-body font-medium text-text">{c.title}</h3>
                        <p className="text-small text-text-muted">{c.body}</p>
                        {c.mark === 'link' ? (
                          <div
                            data-link-compare
                            className="mt-3 flex flex-col gap-1 font-mono text-code"
                          >
                            <span className="text-text">
                              <span className="text-text-muted">In the message: </span>
                              <span
                                className={`${styles.mark} ${styles.red} bg-transparent`}
                                data-link-fake
                              >
                                {LINK_FAKE}
                              </span>
                            </span>
                            <span data-link-real className="text-text">
                              <span className="text-text-muted">The real site: </span>
                              {LINK_REAL}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div
              data-result
              className="elevated relative overflow-hidden rounded-panel border border-border p-5 md:p-6"
            >
              {/* Risk tint (design.md §9: band tinted 8% with the risk colour); fades in as the verdict lands. */}
              <div
                aria-hidden="true"
                data-band
                className="pointer-events-none absolute inset-0 bg-[color-mix(in_srgb,var(--risk-high)_8%,transparent)]"
              />
              <div className="relative">
                <div className="flex flex-wrap items-center gap-3">
                  <RiskBadge level="high" />
                  <ConfidencePill level="high" />
                </div>
                <p className="mt-4 text-body text-text">{RESULT.summary}</p>
                <p className="mt-5 text-small font-medium text-text-muted">What to do now</p>
                <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5 text-body text-text">
                  {RESULT.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </div>
            </div>
          </div>

          <div data-cta className="mt-8">
            <Button asChild size="lg">
              <Link href="/check">
                Check something you received
                <ArrowRight aria-hidden="true" strokeWidth={1.5} />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
