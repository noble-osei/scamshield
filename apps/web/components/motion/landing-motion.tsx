'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

// GSAP, ScrollTrigger and Lenis load in their own chunk, after the page has painted
// and the main thread is idle, only on the landing route (this component is only
// rendered by app/page.tsx). The hero entrance is pure CSS, so nothing here gates LCP.
const Impl = dynamic(() => import('./landing-motion-impl'), { ssr: false });

export function LandingMotion() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const start = () => setReady(true);
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(start, { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(start, 600);
    return () => clearTimeout(t);
  }, []);

  return ready ? <Impl /> : null;
}
