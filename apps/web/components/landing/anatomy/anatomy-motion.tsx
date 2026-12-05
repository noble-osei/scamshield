'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

// GSAP is already in the landing-only chunk; this just adds the story's timeline.
// Mounted when idle so it never competes with LCP. Until then (and forever for
// reduced-motion users, or with JS off) the section shows its final annotated state.
const Impl = dynamic(() => import('./anatomy-motion-impl'), { ssr: false });

type IdleWindow = {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

export function AnatomyMotion() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const w = window as unknown as IdleWindow;
    const start = () => setReady(true);
    let idle: number | undefined;
    let timer: number | undefined;
    if (w.requestIdleCallback) idle = w.requestIdleCallback(start, { timeout: 2000 });
    else timer = window.setTimeout(start, 800);
    return () => {
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);

  return ready ? <Impl /> : null;
}
