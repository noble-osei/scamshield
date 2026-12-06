'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { COPY } from '../../lib/check/copy';
import {
  clearResult,
  getResultSnapshot,
  type RawStoredResult,
  type StoredResult,
} from '../../lib/check/storage';
import { Button } from '../ui/button';
import { ResultContent } from './result-content';

const subscribe = () => () => {};
/** The server (and the first client paint) has no tab storage: `undefined` means "not read yet". */
const serverSnapshot = (): undefined => undefined;

type Checked = { raw: RawStoredResult; result: StoredResult | null; failed?: boolean };

/** Reads the `{ content, assessment }` pair /check left in this tab (spec web/0002, AC-5/13). */
export function ResultView() {
  const router = useRouter();
  const raw = useSyncExternalStore(subscribe, getResultSnapshot, serverSnapshot);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [attempt, setAttempt] = useState(0);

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

  return (
    <ResultContent
      content={result.content}
      assessment={result.assessment}
      focusHeading
      {...(result.image ? { image: result.image } : {})}
      imageOmitted={result.imageOmitted === true}
      onAgain={() => {
        clearResult();
        router.push('/check');
      }}
    />
  );
}
