'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  Link2,
  Mail,
  MessageSquare,
  Phone,
  ThumbsDown,
  ThumbsUp,
  TriangleAlert,
} from 'lucide-react';
import type { Assessment, ReportTo } from '@scamshield/core';
import { COPY } from '../../lib/check/copy';
import type { StoredImage } from '../../lib/check/storage';
import { buildSegments } from '../../lib/check/highlights';
import { boxToPercent, buildMarks, groupLabel, groupMarks, type Mark } from '../../lib/check/marks';
import { channelAction, domainAgeText, hostOf, reportedBy } from '../../lib/check/report';
import {
  ADVISORY_TEXT,
  ADVISORY_URL,
  EXPIRED_BANNER,
  hasExpiredMatch,
  nextExpiry,
  safeBrowsingLine,
  type SafeBrowsingLink,
} from '../../lib/check/safe-browsing';
import { cn } from '../../lib/utils';
import { ConfidencePill } from '../risk/confidence-pill';
import { ClaimsTable, VerifyPanel } from './claims-section';
import type { VerifyData } from '../../lib/check/claims';
import { EvidenceMark } from '../risk/evidence-mark';
import { RISK_LABEL, RiskBadge } from '../risk/risk-badge';
import { Button } from '../ui/button';
import styles from './result.module.css';

const BAND_TINT: Record<Assessment['risk'], string> = {
  low: 'bg-[color-mix(in_srgb,var(--risk-low)_8%,var(--surface-1))]',
  suspicious: 'bg-[color-mix(in_srgb,var(--risk-suspicious)_8%,var(--surface-1))]',
  high: 'bg-[color-mix(in_srgb,var(--risk-high)_8%,var(--surface-1))]',
};

const SEVERITY_LABEL: Record<Assessment['flags'][number]['severity'], string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};
const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low'] as const;

/**
 * `finalUrl` is the last redirect target a server advertised, even if we never connected to it,
 * so the card says "Redirects to <host>" (observed), never "Ends up at" (confirmed). Host only:
 * the full URL may carry tracking tokens. Unparsable values show nothing.
 */
export function redirectHost(finalUrl: string | undefined): string | null {
  if (!finalUrl) return null;
  try {
    return new URL(finalUrl).hostname || null;
  } catch {
    return null;
  }
}

export function redirectNote(hops: number): string {
  const after = hops > 0 ? `after ${hops} ${hops === 1 ? 'redirect' : 'redirects'}. ` : '';
  return `${after}We don't open the page itself.`;
}

const APPROX_NOTE = 'Marks show roughly where each warning sign appears.';

/** The screenshot with its numbered boxes. Boxes are percentages of the image, so they never drift. */
function Screenshot({
  image,
  marks,
  active,
  onActive,
  onOpen,
}: {
  image: StoredImage;
  marks: Mark[];
  active: readonly number[];
  onActive: (flagIndexes: readonly number[]) => void;
  onOpen: (flagIndex: number) => void;
}) {
  return (
    <section aria-labelledby="screenshot-heading">
      <h2 id="screenshot-heading" className="mb-3 text-h3 font-medium">
        Your screenshot
      </h2>
      <div className="relative w-fit max-w-full">
        {/* A data URL from this tab, validated as WebP/JPEG base64; next/image adds nothing here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image.dataUrl}
          width={image.width}
          height={image.height}
          alt="The screenshot you sent"
          className="elevated block h-auto max-h-[70vh] w-auto max-w-full rounded-card"
        />
        {groupMarks(marks).map((g) => (
          <button
            key={g.ns[0]}
            type="button"
            aria-label={groupLabel(g)}
            data-mark={g.ns[0]}
            style={boxToPercent(g.box)}
            onClick={() => onOpen(g.flagIndexes[0]!)}
            onMouseEnter={() => onActive(g.flagIndexes)}
            onMouseLeave={() => onActive([])}
            onFocus={() => onActive(g.flagIndexes)}
            onBlur={() => onActive([])}
            className={cn(
              'absolute cursor-pointer rounded-[2px] outline-2 outline-accent shadow-[0_0_0_1px_var(--bg)]',
              g.flagIndexes.some((i) => active.includes(i)) && 'bg-accent/20 outline-4',
            )}
          >
            <span
              aria-hidden="true"
              className="absolute left-0 top-0 grid min-w-5 place-items-center rounded-br-[4px] bg-accent px-1 text-small font-semibold leading-5 text-accent-ink"
            >
              {g.ns.join(', ')}
            </span>
          </button>
        ))}
      </div>
      {marks.length > 0 ? <p className="mt-2 text-small text-text-muted">{APPROX_NOTE}</p> : null}
    </section>
  );
}

function SafeBrowsingLineView({ link }: { link: SafeBrowsingLink }) {
  const line = safeBrowsingLine(link);
  if (line.kind !== 'flagged') {
    return (
      <p
        data-testid="sb-line"
        className="mt-3 border-t border-border pt-3 text-small text-text-muted"
      >
        {line.text}
      </p>
    );
  }
  return (
    <div data-testid="sb-line" className="mt-3 border-t border-border pt-3">
      <p className="flex items-center gap-2 text-body font-medium text-text">
        <TriangleAlert
          aria-hidden="true"
          strokeWidth={1.5}
          className="size-[18px] text-risk-high"
        />
        {line.title}
      </p>
      <p className="mt-1 text-small text-text-muted">{line.body}</p>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-small">
        {line.learnMore ? (
          <a
            href={line.learnMore.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-text-muted underline underline-offset-4 hover:text-text"
          >
            Learn more: {line.learnMore.label}
          </a>
        ) : null}
        <a
          href={ADVISORY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="text-text-muted underline underline-offset-4 hover:text-text"
        >
          {ADVISORY_TEXT}
        </a>
      </p>
    </div>
  );
}

export function ResultContent({
  content,
  assessment,
  onAgain,
  focusHeading = false,
  image,
  imageOmitted = false,
  now,
  onRecheck,
  canRecheck = true,
  rechecking = false,
  recheckError = null,
  verify,
}: {
  content: string;
  assessment: Assessment;
  onAgain: () => void;
  focusHeading?: boolean;
  /** The shrunk screenshot from this tab, already validated. Boxes come in a later step. */
  image?: StoredImage;
  imageOmitted?: boolean;
  /** Test hook: a fixed clock in ms. Otherwise the page's own clock is used. */
  now?: number;
  /** Resubmits the stored content (spec web/0004, AC-9). */
  onRecheck?: () => void;
  /** False when the original input can't be resent (a screenshot-only check whose image was dropped). */
  canRecheck?: boolean;
  rechecking?: boolean;
  recheckError?: string | null;
  /** Region pack data for the verify panel and claim sources (spec _root/0003, step 4). */
  verify?: VerifyData;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [pulseId, setPulseId] = useState<number | null>(null);
  const [activeFlags, setActiveFlags] = useState<readonly number[]>([]);
  const [clock, setClock] = useState(() => now ?? Date.now());
  const currentTime = now ?? clock;

  // Switch to the expired view the moment the earliest Google match runs out, without a reload.
  useEffect(() => {
    if (now !== undefined) return;
    const current = Date.now();
    // A match that expired after the last render but before this effect ran is caught up on the
    // next tick (delay 0); `clock` then shows it as expired, so this runs once and doesn't loop.
    const stale = hasExpiredMatch(assessment, current) && !hasExpiredMatch(assessment, clock);
    const next = stale ? current : nextExpiry(assessment, current);
    if (next === null) return;
    const t = setTimeout(
      () => setClock(Date.now()),
      stale ? 0 : Math.min(next - current + 50, 2 ** 31 - 1),
    );
    // A suspended tab can miss its timer: re-read the clock when the page comes back.
    const onVisible = () => {
      if (document.visibilityState === 'visible') setClock(Date.now());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [assessment, now, clock]);

  useEffect(() => {
    if (focusHeading) headingRef.current?.focus();
  }, [focusHeading]);

  // When the timer (not a page load) swaps the verdict for the expiry banner, move focus to it so
  // screen readers announce that the old result is no longer valid.
  const expired = hasExpiredMatch(assessment, currentTime);
  const wasExpired = useRef(expired);
  useEffect(() => {
    if (expired && !wasExpired.current) headingRef.current?.focus();
    wasExpired.current = expired;
  }, [expired]);

  if (hasExpiredMatch(assessment, currentTime)) {
    // A flagged link sets the risk band and shapes the summary, so no part of the old verdict is
    // shown: only the banner, the button and what was checked (web/0004, AC-9).
    return (
      <div className="flex flex-col gap-10">
        <section
          aria-labelledby="risk-heading"
          className="rounded-panel border border-border-strong bg-surface-2 p-5 md:p-6"
        >
          <h1
            id="risk-heading"
            ref={headingRef}
            tabIndex={-1}
            className="max-w-[44ch] text-h3 font-medium text-text outline-none"
          >
            {EXPIRED_BANNER}
          </h1>
          <div className="mt-4">
            {canRecheck && imageOmitted && !image ? (
              <p className="mb-3 text-small text-text-muted">{COPY.recheckTextOnly}</p>
            ) : null}
            {canRecheck ? (
              <Button size="lg" onClick={onRecheck} disabled={!onRecheck || rechecking}>
                {rechecking ? 'Checking…' : 'Check again'}
              </Button>
            ) : (
              <>
                <p className="mb-3 text-small text-text-muted">{COPY.recheckUnavailable}</p>
                <Button size="lg" onClick={onAgain}>
                  Start a new check
                </Button>
              </>
            )}
          </div>
          {recheckError ? (
            <p role="alert" className="mt-3 text-small text-risk-high">
              {recheckError}
            </p>
          ) : null}
        </section>
        {image ? (
          <Screenshot image={image} marks={[]} active={[]} onActive={() => {}} onOpen={() => {}} />
        ) : null}
        {content ? (
          <section aria-labelledby="content-heading">
            <h2 id="content-heading" className="mb-3 text-h3 font-medium">
              What you sent
            </h2>
            <p
              data-testid="content"
              className="elevated whitespace-pre-wrap break-words rounded-card p-4 font-mono text-code text-text"
            >
              {content}
            </p>
          </section>
        ) : null}
      </div>
    );
  }

  const segments = buildSegments(content, assessment.flags);
  const flagOrder = assessment.flags
    .map((flag, index) => ({ flag, index }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER.indexOf(a.flag.severity) - SEVERITY_ORDER.indexOf(b.flag.severity) ||
        a.index - b.index,
    );

  const { marks, byFlag } = buildMarks(image ? flagOrder : []);

  function jumpTo(flagIndex: number) {
    const el = document.getElementById(`flag-${flagIndex}`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({
      block: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    setPulseId(null);
    requestAnimationFrame(() => setPulseId(flagIndex));
  }

  let markCount = 0;

  return (
    <div className="flex flex-col gap-10">
      <section
        aria-labelledby="risk-heading"
        className={cn(
          styles.band,
          'rounded-panel border border-border p-5 md:p-6',
          BAND_TINT[assessment.risk],
        )}
      >
        <div className="flex flex-wrap items-center gap-3">
          <RiskBadge level={assessment.risk} />
          <ConfidencePill level={assessment.confidence} />
        </div>
        <h1
          id="risk-heading"
          ref={headingRef}
          tabIndex={-1}
          className="mt-4 text-[32px] font-semibold leading-tight text-text outline-none"
        >
          {RISK_LABEL[assessment.risk]}
        </h1>
        <p className="mt-3 max-w-[60ch] text-body text-text">{assessment.summary}</p>
        {assessment.engine.degraded ? (
          <p className="mt-4 rounded-control border border-border-strong bg-surface-2 p-3 text-small text-text">
            {COPY.degraded}
          </p>
        ) : null}
        {assessment.risk === 'low' ? (
          <p className="mt-4 text-small text-text-muted">{COPY.low}</p>
        ) : null}
      </section>

      {image ? (
        <Screenshot
          image={image}
          marks={marks}
          active={activeFlags}
          onActive={setActiveFlags}
          onOpen={jumpTo}
        />
      ) : imageOmitted ? (
        <p data-testid="image-omitted" className="text-small text-text-muted">
          {COPY.imageOmitted}
        </p>
      ) : null}

      {content ? (
        <section aria-labelledby="content-heading">
          <h2 id="content-heading" className="mb-3 text-h3 font-medium">
            What you sent
          </h2>
          <p
            data-testid="content"
            className="elevated whitespace-pre-wrap break-words rounded-card p-4 font-mono text-code text-text"
          >
            {segments.map((seg, i) =>
              seg.mark ? (
                <EvidenceMark key={i} severity={seg.mark.severity} className={styles.sweep}>
                  <button
                    type="button"
                    aria-label={`${seg.text} (flagged: ${seg.mark.title})`}
                    onClick={() => jumpTo(seg.mark.flagIndex)}
                    style={{ ['--i' as string]: markCount++ }}
                    className="cursor-pointer text-left"
                  >
                    {seg.text}
                  </button>
                </EvidenceMark>
              ) : (
                <span key={i}>{seg.text}</span>
              ),
            )}
          </p>
        </section>
      ) : null}

      {assessment.flags.length > 0 ? (
        <section aria-labelledby="flags-heading">
          <h2 id="flags-heading" className="mb-3 text-h3 font-medium">
            Red flags
          </h2>
          <ul className="flex flex-col gap-3">
            {flagOrder.map(({ flag, index }, position) => (
              <li
                key={`${flag.indicatorId}-${index}`}
                id={`flag-${index}`}
                tabIndex={-1}
                style={{ ['--i' as string]: position }}
                onMouseEnter={() => setActiveFlags([index])}
                onMouseLeave={() => setActiveFlags([])}
                onFocus={() => setActiveFlags([index])}
                onBlur={() => setActiveFlags([])}
                className={cn(
                  styles.flag,
                  'elevated scroll-mt-24 rounded-card p-4',
                  pulseId === index && styles.pulse,
                  activeFlags.includes(index)
                    ? 'outline-2 -outline-offset-2 outline-accent'
                    : 'outline-none',
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-body font-medium text-text">{flag.title}</h3>
                  <span className="rounded-full border border-border-strong px-2 text-small text-text-muted">
                    {SEVERITY_LABEL[flag.severity]}
                  </span>
                </div>
                {byFlag.get(index) ? (
                  <p data-testid="marked-on" className="mt-1 text-small text-text-muted">
                    Marked on your screenshot: {byFlag.get(index)!.join(', ')}
                  </p>
                ) : null}
                <p className="mt-1 text-body text-text-muted">{flag.why}</p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {flag.evidence.map((e, i) => (
                    <li
                      key={i}
                      className="max-w-full break-words rounded-control border border-border bg-surface-2 px-2 py-1 font-mono text-small text-text"
                    >
                      {e.kind === 'text'
                        ? `“${e.quote}”`
                        : e.kind === 'url'
                          ? `${e.url}: ${e.detail}`
                          : e.description}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ClaimsTable claims={assessment.claims ?? []} {...(verify ? { data: verify } : {})} />

      {assessment.links.length > 0 ? (
        <section aria-labelledby="links-heading">
          <h2 id="links-heading" className="mb-3 text-h3 font-medium">
            Link report
          </h2>
          <ul className="flex flex-col gap-3">
            {assessment.links.map((link, i) => (
              <li key={i} className="elevated rounded-card p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Link2
                    aria-hidden="true"
                    strokeWidth={1.5}
                    className="size-[18px] text-text-muted"
                  />
                  <p className="break-all font-mono text-code text-text">{link.domain}</p>
                </div>
                <ul className="mt-2 flex flex-col gap-1 text-small text-text-muted">
                  {redirectHost(link.finalUrl) ? (
                    <li className="break-all">
                      Redirects to{' '}
                      <span className="font-mono text-text">{redirectHost(link.finalUrl)}</span>
                      <span className="block text-text-muted">{redirectNote(link.hops)}</span>
                    </li>
                  ) : null}
                  {link.shortener ? <li>Shortened link</li> : null}
                  {link.lookalikeOf ? <li>Looks like {link.lookalikeOf}</li> : null}
                  <li>{domainAgeText(link)}</li>
                </ul>
                <SafeBrowsingLineView link={link as SafeBrowsingLink} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <VerifyPanel assessment={assessment} {...(verify ? { data: verify } : {})} />

      {assessment.unverified.length > 0 ? (
        <section aria-labelledby="unverified-heading">
          <h2 id="unverified-heading" className="mb-3 text-h3 font-medium">
            Couldn&apos;t verify
          </h2>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-text-muted">
            {assessment.unverified.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="todo-heading">
        <h2 id="todo-heading" className="mb-3 text-h3 font-medium">
          What to do now
        </h2>
        <ol className="flex list-decimal flex-col gap-3 pl-5 text-body text-text">
          {assessment.recommendations.map((r) => (
            <li key={r.id}>
              <span className="font-medium">{r.title}</span>
              <span className="block text-text-muted">{r.body}</span>
            </li>
          ))}
        </ol>

        {assessment.reportTo.length > 0 ? (
          <div className="mt-8">
            <h3 id="report-heading" className="mb-3 scroll-mt-24 text-body font-medium text-text">
              Report it
            </h3>
            <ul className="flex flex-col gap-3">
              {assessment.reportTo.map((r) => {
                const note = reportedBy(r);
                return (
                  <li key={r.id} className="elevated rounded-card p-4">
                    <p className="text-body font-medium text-text">{r.name}</p>
                    {note ? <p className="text-small text-text-muted">{note}</p> : null}
                    {r.note ? <p className="mt-1 text-small text-text-muted">{r.note}</p> : null}
                    {r.tip ? <p className="mt-1 text-small text-text-muted">{r.tip}</p> : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {r.channels.map((ch, i) => {
                        const a = channelAction(ch);
                        return (
                          <Button key={i} asChild variant="secondary" size="md">
                            <a
                              href={a.href}
                              {...(a.external
                                ? { target: '_blank', rel: 'noopener noreferrer' }
                                : {})}
                            >
                              <ChannelIcon type={ch.type} />
                              {a.label}
                            </a>
                          </Button>
                        );
                      })}
                    </div>
                    <p className="mt-3 text-small">
                      <a
                        href={r.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-text-muted underline underline-offset-4 hover:text-text"
                      >
                        Source: {hostOf(r.sourceUrl) ?? r.sourceUrl}
                      </a>
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </section>

      <Feedback assessmentId={assessment.id} />

      <div>
        <Button size="lg" onClick={onAgain}>
          Check something else
          <ArrowRight aria-hidden="true" strokeWidth={1.5} />
        </Button>
      </div>
    </div>
  );
}

function ChannelIcon({ type }: { type: ReportTo['channels'][number]['type'] }) {
  const Icon =
    type === 'web' || type === 'whatsapp'
      ? ExternalLink
      : type === 'email'
        ? Mail
        : type === 'sms'
          ? MessageSquare
          : Phone;
  return <Icon aria-hidden="true" strokeWidth={1.5} />;
}

function Feedback({ assessmentId }: { assessmentId: string }) {
  const [answered, setAnswered] = useState(false);
  function answer(helpful: boolean) {
    // No content in this log line (AGENTS.md). Nothing is posted anywhere until P5.
    console.info('feedback', { assessmentId, helpful });
    setAnswered(true);
  }
  return (
    <section aria-labelledby="feedback-heading" className="border-t border-border pt-6">
      <h2 id="feedback-heading" className="mb-3 text-body font-medium text-text">
        Was this right?
      </h2>
      {answered ? (
        <p role="status" className="text-small text-text-muted">
          {COPY.thanks}
        </p>
      ) : (
        <div className="flex gap-2">
          <Button variant="secondary" size="md" onClick={() => answer(true)}>
            <ThumbsUp aria-hidden="true" strokeWidth={1.5} />
            Yes
          </Button>
          <Button variant="secondary" size="md" onClick={() => answer(false)}>
            <ThumbsDown aria-hidden="true" strokeWidth={1.5} />
            No
          </Button>
        </div>
      )}
    </section>
  );
}
