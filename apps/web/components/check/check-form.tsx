'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, LoaderCircle } from 'lucide-react';
import type { AssessmentCategory } from '@scamshield/core';
import {
  COUNT_FROM,
  MAX_CHARS,
  CATEGORIES,
  STEP_MS,
  type RegionOption,
} from '../../lib/check/constants';
import { COPY, cooldownMessage } from '../../lib/check/copy';
import { isSubmittable, secondsLeft, shouldAutoSubmit } from '../../lib/check/limits';
import { guessRegion } from '../../lib/check/region';
import { loadSavedRegion, saveRegion, saveResult, takeHandoff } from '../../lib/check/storage';
import { submitCheck } from '../../lib/check/submit';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { Textarea } from '../ui/textarea';
import styles from './check.module.css';

type Status = 'idle' | 'submitting';

export function CheckForm({ regions }: { regions: RegionOption[] }) {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [category, setCategory] = useState<AssessmentCategory | null>(null);
  const [region, setRegion] = useState('global');
  const [status, setStatus] = useState<Status>('idle');
  const [submitted, setSubmitted] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(0);
  const [step, setStep] = useState(0);
  const started = useRef(false);
  const inflight = useRef<AbortController | null>(null);

  const run = useCallback(
    async (raw: string, regionCode: string, cat: AssessmentCategory | null) => {
      setError(null);
      setSubmitted(raw.trim());
      setStep(0);
      setStatus('submitting');
      inflight.current?.abort();
      const controller = new AbortController();
      inflight.current = controller;
      const result = await submitCheck(
        raw,
        regionCode,
        cat ?? undefined,
        undefined,
        controller.signal,
      );
      // The visitor left /check (or started another check): drop this answer.
      if (controller.signal.aborted) return;
      if (result.ok) {
        saveResult(result.content, result.assessment);
        router.push('/result');
        return;
      }
      setStatus('idle');
      if (result.kind === 'http' && result.status === 429 && result.retryAfterSeconds) {
        const t = Date.now();
        setNow(t);
        setCooldownUntil(t + result.retryAfterSeconds * 1_000);
      }
      setError(result.message);
    },
    [router],
  );

  // Region guess, then the hero hand off (start the check at once, no category). Runs once after
  // mount because it reads browser only state (time zone, storage); the timeout keeps the state
  // updates out of the effect body.
  useEffect(() => {
    const t = setTimeout(() => {
      if (started.current) return;
      started.current = true;
      const code = guessRegion({
        saved: loadSavedRegion(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        languages: navigator.languages,
        known: regions.map((r) => r.code),
      });
      setRegion(code);
      const handoff = takeHandoff();
      if (handoff) {
        setValue(handoff);
        if (shouldAutoSubmit(handoff)) void run(handoff, code, null);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [regions, run]);

  // Warm the /result validator in the background so the hop after a check doesn't wait on it.
  useEffect(() => {
    const t = setTimeout(() => void import('../../lib/check/validate'), 3_000);
    return () => clearTimeout(t);
  }, []);

  // Counts from the expiry time, not by decrementing, so a throttled background tab stays correct.
  useEffect(() => {
    if (cooldownUntil <= 0) return;
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 1_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [cooldownUntil]);

  // Leaving /check cancels a request still in flight.
  useEffect(() => {
    return () => inflight.current?.abort();
  }, []);

  useEffect(() => {
    if (status !== 'submitting') return;
    const t = setInterval(() => setStep((s) => Math.min(s + 1, COPY.steps.length - 1)), STEP_MS);
    return () => clearInterval(t);
  }, [status]);

  const length = value.length;
  const tooLong = length > MAX_CHARS;
  const cooldown = secondsLeft(cooldownUntil, now);
  const blocked = !isSubmittable(value) || cooldown > 0 || status === 'submitting';

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (blocked) return;
    void run(value, region, category);
  }

  if (status === 'submitting') {
    return (
      <div className="flex flex-col gap-4" data-state="submitting">
        <div className={cn(styles.scanWrap, 'elevated rounded-panel p-4')}>
          <span aria-hidden="true" className={styles.scanLine} />
          <p className="max-h-64 overflow-hidden whitespace-pre-wrap break-words font-mono text-code text-text">
            {submitted}
          </p>
        </div>
        <ol className="flex flex-wrap gap-x-4 gap-y-1 text-small" aria-hidden="true">
          {COPY.steps.map((label, i) => (
            <li
              key={label}
              className={cn(styles.step, i === step ? 'text-text' : 'text-text-muted')}
            >
              {i + 1}. {label}
            </li>
          ))}
        </ol>
        <p
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 text-small text-text-muted"
        >
          <LoaderCircle
            aria-hidden="true"
            strokeWidth={1.5}
            className="size-4 animate-spin motion-reduce:hidden"
          />
          <span>{COPY.steps[step]}…</span>
          <span className={styles.staticLabel}>{COPY.checking}</span>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-2">
        <label htmlFor="check-input" className="text-small font-medium text-text">
          Message, link or email to check
        </label>
        <Textarea
          id="check-input"
          rows={8}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Paste a message, link or email you're unsure about"
          aria-invalid={tooLong || undefined}
          aria-describedby="check-count"
          className="min-h-48"
        />
        <p
          id="check-count"
          role="status"
          className={cn('min-h-5 text-small', tooLong ? 'text-risk-high' : 'text-text-muted')}
        >
          {length >= COUNT_FROM
            ? `${length.toLocaleString('en')} / ${MAX_CHARS.toLocaleString('en')} characters${tooLong ? '. That is too long to check.' : ''}`
            : ''}
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-small font-medium text-text">
          What is it? <span className="font-normal text-text-muted">(optional)</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <Chip
              key={c.value}
              selected={category === c.value}
              onClick={() => setCategory(category === c.value ? null : c.value)}
            >
              {c.label}
            </Chip>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <label htmlFor="check-region" className="text-small font-medium text-text">
          Region
        </label>
        <select
          id="check-region"
          value={region}
          onChange={(e) => {
            setRegion(e.target.value);
            saveRegion(e.target.value);
          }}
          className="h-10 w-full max-w-xs rounded-control border border-border bg-surface-1 px-3 text-body text-text shadow-(--inset-highlight) transition-colors duration-[180ms] hover:border-border-strong focus-visible:border-accent"
        >
          {regions.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>
      </div>

      <div className="sticky bottom-0 -mx-(--gutter) flex flex-col gap-3 border-t border-border bg-bg/90 px-(--gutter) py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        {error ? (
          <p role="alert" className="text-small text-risk-high">
            {error}
            {cooldown > 0 ? <span className="block">{cooldownMessage(cooldown)}</span> : null}
          </p>
        ) : null}
        <Button
          type="submit"
          size="lg"
          disabled={blocked}
          className="w-full md:w-auto md:self-start"
        >
          Check
          <ArrowRight aria-hidden="true" strokeWidth={1.5} />
        </Button>
      </div>
    </form>
  );
}
