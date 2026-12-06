import { CircleHelp, CircleCheck, TriangleAlert } from 'lucide-react';
import type { Assessment, Claim } from '@scamshield/core';
import {
  CLAIM_STATUS,
  claimSourceNote,
  showVerifyPanel,
  verifyEntries,
  type ClaimStatusView,
  type VerifyData,
} from '../../lib/check/claims';
import { channelAction, hostOf, reportedBy } from '../../lib/check/report';
import { cn } from '../../lib/utils';

const STATUS_ICON = {
  check: CircleCheck,
  question: CircleHelp,
  warning: TriangleAlert,
} as const;

function StatusLabel({ status }: { status: ClaimStatusView }) {
  const Icon = STATUS_ICON[status.icon];
  return (
    <span className="inline-flex items-center gap-1.5 font-medium text-text">
      <Icon
        aria-hidden="true"
        strokeWidth={1.5}
        className={cn(
          'size-[18px] shrink-0',
          status.icon === 'warning' ? 'text-risk-suspicious' : 'text-text-muted',
        )}
      />
      {status.label}
    </span>
  );
}

function SourceLink({ claim, data }: { claim: Claim; data?: VerifyData }) {
  if (!claim.sourceUrl) return null;
  const reported = claimSourceNote(claim, data);
  return (
    <span className="block">
      <a
        href={claim.sourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-text-muted underline underline-offset-4 hover:text-text"
      >
        Source: {hostOf(claim.sourceUrl) ?? claim.sourceUrl}
      </a>
      {reported ? <span className="block text-text-muted">{reported}</span> : null}
    </span>
  );
}

/** AC-10. A real table from tablet up; stacked rows on a phone so nothing scrolls sideways. */
export function ClaimsTable({ claims, data }: { claims: readonly Claim[]; data?: VerifyData }) {
  if (claims.length === 0) return null;
  return (
    <section aria-labelledby="claims-heading">
      <h2 id="claims-heading" className="mb-3 text-h3 font-medium">
        Claims
      </h2>
      <div className="elevated rounded-card">
        <table className="block w-full border-collapse text-left text-small md:table">
          <thead className="sr-only md:not-sr-only md:table-header-group">
            <tr className="border-b border-border text-text-muted">
              <th scope="col" className="p-3 font-medium">
                Claim
              </th>
              <th scope="col" className="p-3 font-medium">
                Status
              </th>
              <th scope="col" className="p-3 font-medium">
                Note
              </th>
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {claims.map((c, i) => (
              <tr
                key={i}
                className="block border-b border-border p-3 last:border-b-0 md:table-row md:p-0"
              >
                <th
                  scope="row"
                  className="block pb-2 text-body font-medium text-text md:table-cell md:p-3 md:align-top"
                >
                  {c.text}
                </th>
                <td className="block pb-2 md:table-cell md:p-3 md:align-top">
                  <StatusLabel status={CLAIM_STATUS[c.status]} />
                </td>
                <td className="block text-text-muted md:table-cell md:p-3 md:align-top">
                  {c.note ? <span className="block">{c.note}</span> : null}
                  <SourceLink claim={c} {...(data ? { data } : {})} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** AC-11: region `howToVerify` entries for the category, then the relevant report channels. */
export function VerifyPanel({ assessment, data }: { assessment: Assessment; data?: VerifyData }) {
  if (!showVerifyPanel(assessment, data)) return null;
  const entries = verifyEntries(assessment.category, data);
  return (
    <section aria-labelledby="verify-heading">
      <h2 id="verify-heading" className="mb-3 text-h3 font-medium">
        How to verify this yourself
      </h2>
      {entries.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {entries.map((v) => (
            <li key={v.id} className="elevated rounded-card p-4">
              <p className="text-body font-medium text-text">{v.title}</p>
              <p className="mt-1 text-body text-text-muted">{v.body}</p>
              <p className="mt-3 text-small">
                <a
                  href={v.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-text-muted underline underline-offset-4 hover:text-text"
                >
                  Source: {hostOf(v.sourceUrl) ?? v.sourceUrl}
                </a>
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      {assessment.reportTo.length > 0 ? (
        <div className={entries.length > 0 ? 'mt-6' : ''}>
          <h3 className="mb-2 text-body font-medium text-text">Ask or report here</h3>
          <ul className="flex flex-col gap-2 text-small text-text-muted">
            {assessment.reportTo.map((r) => (
              <li key={r.id}>
                <span className="font-medium text-text">{r.name}</span>
                {': '}
                {r.channels.map((ch, i) => {
                  const a = channelAction(ch);
                  return (
                    <span key={i}>
                      {i > 0 ? ', ' : ''}
                      <a
                        href={a.href}
                        {...(a.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                        className="underline underline-offset-4 hover:text-text"
                      >
                        {a.label}
                      </a>
                    </span>
                  );
                })}
                {reportedBy(r) ? <span className="block">{reportedBy(r)}</span> : null}
                <span className="block">
                  <a
                    href={r.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4 hover:text-text"
                  >
                    Source: {hostOf(r.sourceUrl) ?? r.sourceUrl}
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
