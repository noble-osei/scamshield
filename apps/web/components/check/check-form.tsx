'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { ArrowRight, ImagePlus, LoaderCircle, X } from 'lucide-react';
import type { AssessmentCategory } from '@scamshield/core';
import {
  COUNT_FROM,
  MAX_CHARS,
  CATEGORIES,
  IMAGE_ACCEPT,
  STEP_MS,
  type RegionOption,
} from '../../lib/check/constants';
import { COPY, cooldownMessage } from '../../lib/check/copy';
import { isSubmittable, secondsLeft, shouldAutoSubmit } from '../../lib/check/limits';
import type { PreparedImage } from '../../lib/check/image';
import {
  buildGuided,
  EMPTY_GUIDED,
  isGuidedCategory,
  type GuidedState,
} from '../../lib/check/guided';
import { guessRegion } from '../../lib/check/region';
import { loadSavedRegion, saveRegion, saveResult, takeHandoff } from '../../lib/check/storage';
import { SB_NOTICE } from '../../lib/check/safe-browsing';
import { submitCheck } from '../../lib/check/submit';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { Textarea } from '../ui/textarea';
import { GuidedForm } from './guided-form';
import styles from './check.module.css';

type Status = 'idle' | 'submitting';

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CheckForm({ regions }: { regions: RegionOption[] }) {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [category, setCategory] = useState<AssessmentCategory | null>(null);
  const [guided, setGuided] = useState<GuidedState>(EMPTY_GUIDED);
  const [region, setRegion] = useState('global');
  const [status, setStatus] = useState<Status>('idle');
  const [submitted, setSubmitted] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(0);
  const [step, setStep] = useState(0);
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const addToken = useRef(0);
  // True from submit until the check fails, so a paste can't swap the image mid request.
  const submitting = useRef(false);
  const started = useRef(false);
  const inflight = useRef<AbortController | null>(null);

  const run = useCallback(
    async (
      raw: string,
      regionCode: string,
      cat: AssessmentCategory | null,
      img: PreparedImage | null = null,
      guidedAnswers: GuidedState = EMPTY_GUIDED,
    ) => {
      submitting.current = true;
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
        img?.blob,
        buildGuided(cat, guidedAnswers),
      );
      // The visitor left /check (or started another check): drop this answer.
      if (controller.signal.aborted) return;
      if (result.ok) {
        saveResult(
          result.content,
          result.assessment,
          undefined,
          img ? { dataUrl: img.dataUrl, width: img.width, height: img.height } : undefined,
        );
        router.push('/result');
        return;
      }
      submitting.current = false;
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

  // The image code (sniff, shrink, re-encode) loads only now, so /check's first bundle stays small
  // (spec web/0003, AC-7). A newer pick replaces an older one still being prepared (AC-3).
  const addFile = useCallback(async (file: File) => {
    if (submitting.current) return;
    const token = ++addToken.current;
    setImageError(null);
    setPreparing(true);
    try {
      const { prepareImage } = await import('../../lib/check/image');
      const result = await prepareImage(file);
      if (token !== addToken.current) return;
      if (result.ok) setImage(result.image);
      else setImageError(result.message);
    } catch {
      if (token === addToken.current) setImageError(COPY.imageUnreadable);
    } finally {
      if (token === addToken.current) setPreparing(false);
    }
  }, []);

  // Pasting an image anywhere on the page adds it (AC-2). Pasting text is left alone.
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) =>
        f.type.startsWith('image/'),
      );
      if (!file) return;
      e.preventDefault();
      void addFile(file);
    }
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [addFile]);

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  function onDragOver(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragging(true);
  }
  function onDragLeave(e: DragEvent) {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
  }
  function onDrop(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void addFile(file);
  }
  function removeImage() {
    addToken.current++;
    setPreparing(false);
    setImage(null);
    setImageError(null);
  }

  const length = value.length;
  const tooLong = length > MAX_CHARS;
  const cooldown = secondsLeft(cooldownUntil, now);
  const blocked =
    !isSubmittable(value, image !== null) || preparing || cooldown > 0 || status === 'submitting';

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (blocked) return;
    void run(value, region, category, image, guided);
  }

  if (status === 'submitting') {
    return (
      <div className="flex flex-col gap-4" data-state="submitting">
        <div className={cn(styles.scanWrap, 'elevated rounded-panel p-4')}>
          <span aria-hidden="true" className={styles.scanLine} />
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={image.dataUrl}
              alt=""
              className="mb-3 max-h-48 w-auto max-w-full rounded-control"
            />
          ) : null}
          {submitted ? (
            <p className="max-h-64 overflow-hidden whitespace-pre-wrap break-words font-mono text-code text-text">
              {submitted}
            </p>
          ) : null}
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
        <div
          data-dragging={dragging || undefined}
          onDragOver={onDragOver}
          onDragEnter={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className={cn(
            'relative flex flex-col gap-3 rounded-card',
            dragging && 'outline-2 -outline-offset-2 outline-dashed outline-accent',
          )}
        >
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
          {dragging ? (
            <p
              aria-hidden="true"
              className="absolute inset-0 grid place-items-center rounded-card bg-bg/80 text-body font-medium text-text"
            >
              {COPY.dropHere}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInput}
              type="file"
              accept={IMAGE_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void addFile(file);
              }}
            />
            <Button
              variant="secondary"
              size="md"
              onClick={() => fileInput.current?.click()}
              disabled={preparing}
            >
              <ImagePlus aria-hidden="true" strokeWidth={1.5} />
              {image ? COPY.replaceScreenshot : COPY.addScreenshot}
            </Button>
            {preparing ? (
              <p role="status" className="text-small text-text-muted">
                {COPY.imagePreparing}
              </p>
            ) : null}
            {image && !preparing ? (
              <div className="flex items-center gap-3" data-testid="screenshot-chip">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image.dataUrl}
                  alt="Your screenshot"
                  width={48}
                  height={48}
                  className="size-12 rounded-control border border-border object-cover"
                />
                <span className="text-small text-text-muted">{formatBytes(image.size)}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={removeImage}
                  aria-label={COPY.removeScreenshot}
                >
                  <X aria-hidden="true" strokeWidth={1.5} />
                </Button>
              </div>
            ) : null}
          </div>
          {imageError ? (
            <p role="alert" className="text-small text-risk-high">
              {imageError}
            </p>
          ) : null}
        </div>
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

      {isGuidedCategory(category) ? (
        <GuidedForm category={category} state={guided} onChange={setGuided} />
      ) : null}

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
        <p data-testid="sb-notice" className="max-w-[60ch] text-small text-text-muted">
          {SB_NOTICE}
        </p>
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
