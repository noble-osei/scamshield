'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { COPY, cooldownMessage } from '../../lib/check/copy';
import { recheck } from '../../lib/check/recheck';
import {
  clearResult,
  getResultSnapshot,
  saveResult,
  type RawStoredResult,
  type StoredResult,
} from '../../lib/check/storage';
import { Button } from '../ui/button';
import type { VerifyByRegion } from '../../lib/check/claims';
import { ResultContent } from './result-content';

const subscribe = () => () => {};
/** The server (and the first client paint) has no tab storage: `undefined` means "not read yet". */
const serverSnapshot = (): undefined => undefined;

type Checked = { raw: RawStoredResult; result: StoredResult | null; failed?: boolean };

/** Reads the `{ content, assessment }` pair /check left in this tab (spec web/0002, AC-5/13). */
export function ResultView({ verifyByRegion = {} }: { verifyByRegion?: VerifyByRegion }) {
  const router = useRouter();
  const raw = useSyncExternalStore(subscribe, getResultSnapshot, serverSnapshot);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [rechecking, setRechecking] = useState(false);
  const [recheckError, setRecheckError] = useState<string | null>(null);
  const [, setVersion] = useState(0);
  const [cooling, setCooling] = useState(false);
  const inflight = useRef<AbortController | null>(null);
  const coolTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Absolute end of the cooldown: a timer pauses while a page sits in the back/forward cache, so
  // the deadline is checked again when the page comes back.
  const coolUntil = useRef(0);
  const endCoolingRef = useRef<() => void>(() => {});

  useEffect(() => {
    function endCooling() {
      if (coolTimer.current) clearTimeout(coolTimer.current);
      coolTimer.current = null;
      coolUntil.current = 0;
      setCooling(false);
      setRecheckError(null);
    }
    function onResume() {
      if (coolUntil.current > 0 && Date.now() >= coolUntil.current) endCooling();
    }
    endCoolingRef.current = endCooling;
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pageshow', onResume);
    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('pageshow', onResume);
      inflight.current?.abort();
      if (coolTimer.current) clearTimeout(coolTimer.current);
    };
  }, []);

  // Validate with core's schema, loaded on demand so the first paint never waits for it.
  useEffect(() => {
    if (!raw) return;
    let live = true;
    void import('../../lib/check/validate')
      .then((m) => {
        if (live) setChecked({ raw, result: m.validateStored(raw) });
      })
      .catch(() => {
        // The validator chunk didn't load (offline, flaky network): offer a retry, don't hang.
        if (live) setChecked({ raw, result: null, failed: true });
      });
    return () => {
      live = false;
    };
  }, [raw, attempt]);

  const waiting = raw === undefined || (raw !== null && checked?.raw !== raw);
  if (waiting) {
    // Real text from the server so the page has something to paint before any JS runs.
    return <p className="text-body text-text-muted">Opening your result…</p>;
  }

  if (checked?.failed) {
    return (
      <div className="flex flex-col items-start gap-4" role="alert">
        <p className="text-body text-text">{COPY.loadFailed}</p>
        <Button
          size="lg"
          onClick={() => {
            setChecked(null);
            setAttempt((n) => n + 1);
          }}
        >
          {COPY.retry}
        </Button>
      </div>
    );
  }

  const result = raw === null ? null : (checked?.result ?? null);
  if (!result) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-h3 font-medium">{COPY.emptyResult}</h1>
        <Button asChild size="lg">
          <Link href="/check">Check a message or link</Link>
        </Button>
      </div>
    );
  }

  async function onRecheck() {
    if (!result || rechecking) return;
    setRecheckError(null);
    setRechecking(true);
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    const r = await recheck(result, controller.signal);
    if (controller.signal.aborted) return;
    setRechecking(false);
    if (!r.ok) {
      setRecheckError(r.message);
      // Honour Retry-After like the check form: keep the button off for the refusal window.
      if (r.kind === 'http' && r.status === 429 && r.retryAfterSeconds) {
        setRecheckError(cooldownMessage(r.retryAfterSeconds));
        setCooling(true);
        if (coolTimer.current) clearTimeout(coolTimer.current);
        coolUntil.current = Date.now() + r.retryAfterSeconds * 1_000;
        coolTimer.current = setTimeout(() => endCoolingRef.current(), r.retryAfterSeconds * 1_000);
      }
      return;
    }
    saveResult(r.content, r.assessment, undefined, result.image ? result.image : undefined);
    // The store has no subscription, so re-render to read the new result.
    setVersion((v) => v + 1);
  }

  return (
    <ResultContent
      content={result.content}
      assessment={result.assessment}
      focusHeading
      {...(verifyByRegion[result.assessment.region]
        ? { verify: verifyByRegion[result.assessment.region]! }
        : {})}
      {...(result.image ? { image: result.image } : {})}
      imageOmitted={result.imageOmitted === true}
      onRecheck={cooling ? undefined : () => void onRecheck()}
      canRecheck={result.content.trim() !== '' || result.image !== undefined}
      rechecking={rechecking}
      recheckError={recheckError}
      onAgain={() => {
        clearResult();
        router.push('/check');
      }}
    />
  );
}
