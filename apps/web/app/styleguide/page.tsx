import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Chip } from '../../components/ui/chip';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { ConfidencePill } from '../../components/risk/confidence-pill';
import { EvidenceMark } from '../../components/risk/evidence-mark';
import { RiskBadge } from '../../components/risk/risk-badge';
import { COLOR_TOKENS, RADIUS_TOKENS, SPACE_TOKENS, readTokenValues } from './tokens';

export const metadata: Metadata = {
  title: 'Styleguide',
  robots: { index: false, follow: false },
};

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-border py-12">
      <h2 id={id} className="mb-8 text-h3 font-medium">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="mb-3 text-small font-medium text-text-muted">{children}</p>;
}

export default function StyleguidePage() {
  const values = readTokenValues();

  return (
    <main className="mx-auto max-w-content px-(--gutter) pb-24 pt-[calc(var(--nav-h)+48px)]">
      <p className="mb-4 text-small font-medium uppercase tracking-[0.08em] text-text-muted">
        Internal
      </p>
      <h1 className="font-serif text-h2">Styleguide</h1>
      <p className="mt-4 max-w-[60ch] text-text-muted">
        Tokens, type, primitives and risk components. Values are read from{' '}
        <code className="text-code text-text">app/globals.css</code>, the single source of truth.
      </p>

      <Section id="colour" title="Colour tokens">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {COLOR_TOKENS.map(([name, use]) => (
            <li key={name} className="elevated flex items-center gap-4 rounded-card p-3">
              <span
                aria-hidden="true"
                className="size-12 shrink-0 rounded-control border border-border-strong"
                style={{ background: `var(${name})` }}
              />
              <span className="min-w-0">
                <span className="block font-mono text-code text-text">{name}</span>
                <span className="block truncate font-mono text-small text-text-muted">
                  {values[name] ?? ''}
                </span>
                <span className="block text-small text-text-muted">{use}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="type" title="Type scale">
        <div className="flex flex-col gap-10">
          <div>
            <Label>Display · Instrument Serif</Label>
            <p className="font-serif text-display">
              Know a scam <em>before</em> it costs you.
            </p>
          </div>
          <div>
            <Label>H2 · Instrument Serif (landing only)</Label>
            <p className="font-serif text-h2">How it works</p>
          </div>
          <div>
            <Label>H3 / UI title · Geist Medium</Label>
            <p className="text-h3 font-medium">This message asks for your one-time code</p>
          </div>
          <div>
            <Label>Body · Geist Regular, 16 / 1.6</Label>
            <p className="max-w-[68ch] text-body">
              Real banks never ask for a one-time code. If a message does, stop, and contact the
              bank using the number on your card.
            </p>
          </div>
          <div>
            <Label>Small / label · Geist Medium 13</Label>
            <p className="text-small font-medium">Region · Global</p>
          </div>
          <div>
            <Label>Mono · Geist Mono (user content, URLs, codes)</Label>
            <p className="font-mono text-code">parcelgo-redelivery.help/pay</p>
          </div>
        </div>
      </Section>

      <Section id="spacing" title="Spacing and radii">
        <Label>8px scale</Label>
        <ul className="mb-10 flex flex-col gap-2">
          {SPACE_TOKENS.map((name) => (
            <li key={name} className="flex items-center gap-4">
              <span className="w-28 font-mono text-small text-text-muted">{name}</span>
              <span className="w-14 font-mono text-small text-text-muted">{values[name]}</span>
              <span
                aria-hidden="true"
                className="h-3 rounded-sm bg-accent"
                style={{ width: `var(${name})` }}
              />
            </li>
          ))}
        </ul>
        <Label>Radii</Label>
        <ul className="flex flex-wrap gap-6">
          {RADIUS_TOKENS.map(([name, use]) => (
            <li key={name} className="flex flex-col gap-2">
              <span
                aria-hidden="true"
                className="size-24 border border-border-strong bg-surface-2"
                style={{ borderRadius: `var(${name})` }}
              />
              <span className="font-mono text-small text-text-muted">
                {name} · {values[name]}
              </span>
              <span className="text-small text-text-muted">{use}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="buttons" title="Buttons">
        <div className="flex flex-col gap-8">
          {(['primary', 'secondary', 'ghost'] as const).map((variant) => (
            <div key={variant}>
              <Label>{variant}</Label>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant={variant} size="sm">
                  Small
                </Button>
                <Button variant={variant}>Check now</Button>
                <Button variant={variant} size="lg">
                  Check something
                  <ArrowRight aria-hidden="true" strokeWidth={1.5} />
                </Button>
                <Button variant={variant} disabled>
                  Disabled
                </Button>
                <Button
                  variant={variant}
                  className="outline-2 outline-offset-3 outline-accent"
                  tabIndex={-1}
                >
                  Focus ring (forced)
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section id="inputs" title="Inputs">
        <div className="grid max-w-2xl gap-6">
          <div>
            <label htmlFor="sg-input" className="mb-2 block text-small font-medium">
              Link
            </label>
            <Input id="sg-input" placeholder="https://parcelgo-redelivery.help/pay" />
          </div>
          <div>
            <label htmlFor="sg-textarea" className="mb-2 block text-small font-medium">
              Message
            </label>
            <Textarea id="sg-textarea" placeholder="Paste the message you received" />
          </div>
          <div>
            <label htmlFor="sg-disabled" className="mb-2 block text-small font-medium">
              Disabled
            </label>
            <Input id="sg-disabled" placeholder="Not available" disabled />
          </div>
          <div className="flex gap-3">
            <Input aria-label="Search" placeholder="Search articles" />
            <Button variant="secondary" aria-label="Search">
              <Search aria-hidden="true" strokeWidth={1.5} />
            </Button>
          </div>
        </div>
      </Section>

      <Section id="chips" title="Chips and badges">
        <Label>Chips (pill allowed)</Label>
        <div className="mb-8 flex flex-wrap gap-2">
          <Chip selected>Messages</Chip>
          <Chip>Links</Chip>
          <Chip>Screenshots</Chip>
          <Chip>Job offers</Chip>
          <Chip>Investments</Chip>
          <Chip disabled>Disabled</Chip>
        </div>
        <Label>Badges (neutral)</Label>
        <div className="flex flex-wrap gap-2">
          <Badge>Ghana</Badge>
          <Badge>Official source</Badge>
          <Badge>Reported by news</Badge>
        </div>
      </Section>

      <Section id="risk" title="Risk badges and confidence">
        <Label>RiskBadge · icon + word, never colour alone</Label>
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <RiskBadge level="low" />
          <RiskBadge level="suspicious" />
          <RiskBadge level="high" />
        </div>
        <div className="mb-8 flex flex-wrap items-center gap-3">
          <RiskBadge level="low" size="sm" />
          <RiskBadge level="suspicious" size="sm" />
          <RiskBadge level="high" size="sm" />
        </div>
        <Label>ConfidencePill · neutral</Label>
        <div className="flex flex-wrap gap-3">
          <ConfidencePill level="low" />
          <ConfidencePill level="medium" />
          <ConfidencePill level="high" />
        </div>
      </Section>

      <Section id="evidence" title="Evidence highlight">
        <div className="elevated max-w-2xl rounded-card p-5">
          <p className="font-mono text-code">
            ParcelGo: Your parcel is on hold due to unpaid customs fee (
            <EvidenceMark severity="suspicious">$1.99</EvidenceMark>). Pay{' '}
            <EvidenceMark severity="high">within 2 hours</EvidenceMark> or it will be returned:{' '}
            <EvidenceMark severity="high">parcelgo-redelivery.help/pay</EvidenceMark>
          </p>
        </div>
        <p className="mt-3 max-w-[60ch] text-small text-text-muted">
          Highlight uses the evidence background plus an underline in the flag&apos;s risk colour.
          The sample message is from a fictional brand.
        </p>
      </Section>
    </main>
  );
}
