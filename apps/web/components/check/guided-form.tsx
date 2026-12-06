'use client';

import { useId } from 'react';
import {
  CHANNELS,
  GUIDED_COPY,
  MAX,
  YES_NO,
  type Channel,
  type GuidedState,
  type YesNo,
} from '../../lib/check/guided';
import { Chip } from '../ui/chip';
import { Input } from '../ui/input';

const SELECT_CLASS =
  'h-11 w-full rounded-control border border-border bg-surface-1 px-3 text-body text-text shadow-(--inset-highlight) transition-colors duration-[180ms] hover:border-border-strong focus-visible:border-accent';

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="text-small font-medium text-text">
        {label}
      </label>
      {children}
    </div>
  );
}

function YesNoChips({
  legend,
  value,
  onChange,
}: {
  legend: string;
  value: YesNo | undefined;
  onChange: (v: YesNo | undefined) => void;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-small font-medium text-text">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {YES_NO.map((o) => (
          <Chip
            key={o.value}
            selected={value === o.value}
            onClick={() => onChange(value === o.value ? undefined : o.value)}
          >
            {o.label}
          </Chip>
        ))}
      </div>
    </fieldset>
  );
}

function ChannelSelect({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: Channel | undefined;
  onChange: (v: Channel | undefined) => void;
}) {
  return (
    <Field id={id} label={label}>
      <select
        id={id}
        value={value ?? ''}
        onChange={(e) => onChange((e.target.value || undefined) as Channel | undefined)}
        className={SELECT_CLASS}
      >
        <option value="">Skip</option>
        {CHANNELS.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * The optional questions for a job or investment offer (spec _root/0003, AC-9). Every answer is
 * skippable. Answers live in the parent so switching category keeps them until submit.
 */
export function GuidedForm({
  category,
  state,
  onChange,
}: {
  category: 'job' | 'investment';
  state: GuidedState;
  onChange: (next: GuidedState) => void;
}) {
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;

  if (category === 'job') {
    const c = GUIDED_COPY.job;
    const a = state.job;
    const set = (patch: Partial<typeof a>) => onChange({ ...state, job: { ...a, ...patch } });
    return (
      <fieldset
        data-testid="guided-job"
        className="flex min-w-0 flex-col gap-4 rounded-card border border-border bg-surface-1 p-4"
      >
        <legend className="px-1 text-small font-medium text-text">{c.title}</legend>
        <p className="text-small text-text-muted">{c.hint}</p>
        <ChannelSelect
          id={id('channel')}
          label={c.contactChannel}
          value={a.contactChannel}
          onChange={(v) => set({ contactChannel: v })}
        />
        <YesNoChips
          legend={c.askedToPay}
          value={a.askedToPay}
          onChange={(v) => set({ askedToPay: v })}
        />
        {a.askedToPay === 'yes' ? (
          <Field id={id('amount')} label={c.payAmount}>
            <Input
              id={id('amount')}
              value={a.payAmount ?? ''}
              maxLength={MAX.payAmount}
              placeholder={c.payAmountPlaceholder}
              onChange={(e) => set({ payAmount: e.target.value })}
            />
          </Field>
        ) : null}
        <Field id={id('org')} label={c.organisation}>
          <Input
            id={id('org')}
            value={a.organisation ?? ''}
            maxLength={MAX.organisation}
            placeholder={c.organisationPlaceholder}
            onChange={(e) => set({ organisation: e.target.value })}
          />
        </Field>
        <Field id={id('promise')} label={c.promise}>
          <Input
            id={id('promise')}
            value={a.promise ?? ''}
            maxLength={MAX.promise}
            placeholder={c.promisePlaceholder}
            onChange={(e) => set({ promise: e.target.value })}
          />
        </Field>
      </fieldset>
    );
  }

  const c = GUIDED_COPY.investment;
  const a = state.investment;
  const set = (patch: Partial<typeof a>) => onChange({ ...state, investment: { ...a, ...patch } });
  return (
    <fieldset
      data-testid="guided-investment"
      className="flex min-w-0 flex-col gap-4 rounded-card border border-border bg-surface-1 p-4"
    >
      <legend className="px-1 text-small font-medium text-text">{c.title}</legend>
      <p className="text-small text-text-muted">{c.hint}</p>
      <ChannelSelect
        id={id('channel')}
        label={c.contactChannel}
        value={a.contactChannel}
        onChange={(v) => set({ contactChannel: v })}
      />
      <Field id={id('deposit')} label={c.deposit}>
        <Input
          id={id('deposit')}
          value={a.deposit ?? ''}
          maxLength={MAX.deposit}
          placeholder={c.depositPlaceholder}
          onChange={(e) => set({ deposit: e.target.value })}
        />
      </Field>
      <Field id={id('return')} label={c.promisedReturn}>
        <Input
          id={id('return')}
          value={a.promisedReturn ?? ''}
          maxLength={MAX.promisedReturn}
          placeholder={c.promisedReturnPlaceholder}
          onChange={(e) => set({ promisedReturn: e.target.value })}
        />
      </Field>
      <Field id={id('org')} label={c.organisation}>
        <Input
          id={id('org')}
          value={a.organisation ?? ''}
          maxLength={MAX.organisation}
          placeholder={c.organisationPlaceholder}
          onChange={(e) => set({ organisation: e.target.value })}
        />
      </Field>
      <YesNoChips
        legend={c.recruitBonus}
        value={a.recruitBonus}
        onChange={(v) => set({ recruitBonus: v })}
      />
    </fieldset>
  );
}
