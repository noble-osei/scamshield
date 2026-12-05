'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { decideShield, detectShieldEnv } from './eligibility';
import { isShieldDebug, monitorFrameRate, readForcePoster, writeForcePoster } from './fps-guard';

// Own chunk (three + R3F + drei). Imported nowhere but here, and this file is only
// rendered by the landing hero, so no other route ever ships three.js.
const ShieldScene = dynamic(() => import('./shield-scene'), { ssr: false });

type Mode = 'poster' | '3d' | 'capture';

type IdleWindow = {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

function debugLog(detail: Record<string, unknown>) {
  if (isShieldDebug(window.location.search)) console.info('[shield]', detail);
}

function readMode(log = false): Mode {
  // `?shield=capture` is used by scripts/capture-shield-poster.ts only.
  if (new URLSearchParams(window.location.search).get('shield') === 'capture') return 'capture';
  // A slow device already failed the frame-rate guard this session.
  if (readForcePoster()) {
    if (log) debugLog({ mode: 'poster', rule: 'slow-fps-earlier-this-session' });
    return 'poster';
  }
  const env = detectShieldEnv();
  const decision = decideShield(env);
  if (log) debugLog({ mode: decision.render3D ? '3d' : 'poster', rule: decision.rule, ...env });
  return decision.render3D ? '3d' : 'poster';
}

/**
 * Static poster first (always in the HTML, so it can be the LCP image and is all that
 * mobile / reduced-motion / low-power devices ever get). On capable desktops the live
 * scene mounts after load + idle, and the poster fades out once it has drawn.
 */
export function ShieldHero({ className = '' }: { className?: string }) {
  const [mode, setMode] = useState<Mode>('poster');
  const [mounted, setMounted] = useState(false);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const visibleRef = useRef(true);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    const next = readMode(true);
    if (next === 'poster') return;
    // State is only set from scheduled callbacks (never synchronously in the effect).
    const start = () => {
      // Re-check: the viewport or motion preference may have changed while we waited.
      // The explicit capture mode bypasses eligibility on purpose.
      if (readMode() === 'poster') return;
      setMode(next);
      setMounted(true);
    };
    const w = window as unknown as IdleWindow;
    let idle: number | undefined;
    let timer: number | undefined;
    const afterLoad = () => {
      if (next === 'capture') timer = window.setTimeout(start, 0);
      else if (w.requestIdleCallback) idle = w.requestIdleCallback(start, { timeout: 3000 });
      else timer = window.setTimeout(start, 1000);
    };
    if (document.readyState === 'complete') afterLoad();
    else window.addEventListener('load', afterLoad, { once: true });
    return () => {
      window.removeEventListener('load', afterLoad);
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el || !mounted || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? true));
    io.observe(el);
    return () => io.disconnect();
  }, [mounted]);

  // Once the scene is up, keep watching: if the device stops being eligible (window narrowed,
  // reduced motion switched on), unmount the canvas and show the poster again.
  // The capture bypass never listens (it is a one-off scripted page).
  useEffect(() => {
    if (!mounted || mode !== '3d') return;
    const recheck = () => {
      if (readMode() === 'poster') {
        setMounted(false);
        setReady(false);
      }
    };
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    window.addEventListener('resize', recheck);
    motion.addEventListener('change', recheck);
    return () => {
      window.removeEventListener('resize', recheck);
      motion.removeEventListener('change', recheck);
    };
  }, [mounted, mode]);

  // Runtime performance guard: once the scene is drawing, measure the frame rate. A slow device
  // gets the poster for the rest of the session. Capture mode is a scripted one-off: never guard it.
  useEffect(() => {
    if (!mounted || !ready || mode !== '3d') return;
    return monitorFrameRate({
      isActive: () => visibleRef.current,
      onDone: (fps, slow) => {
        debugLog({ measuredFps: Math.round(fps), slow });
        if (!slow) return;
        writeForcePoster();
        setMounted(false);
        setReady(false);
      },
    });
  }, [mounted, ready, mode]);

  const live = mounted && ready;

  return (
    <div
      ref={box}
      aria-hidden="true"
      // The scene owns its own exit motion once it is live (design.md §7.2).
      {...(live ? {} : { 'data-hero-forward': true })}
      data-shield-ready={mode === 'capture' ? ready : undefined}
      className={`pointer-events-none relative mx-auto aspect-square w-full max-w-[420px] ${className}`}
    >
      <div className="absolute inset-[-20%] bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--accent)_14%,transparent),transparent)]" />
      {/* eslint-disable-next-line @next/next/no-img-element -- static AVIF poster, intentionally not optimised */}
      <img
        data-shield-poster
        src="/hero/shield-poster.avif"
        width={840}
        height={840}
        alt=""
        decoding="async"
        className={`absolute inset-0 size-full object-contain transition-opacity duration-500 ${live ? 'opacity-0' : 'opacity-100'}`}
      />
      {mounted ? (
        <div className="absolute inset-0" data-shield-canvas>
          <ShieldScene
            active={visible}
            poster={mode === 'capture'}
            onReady={() => setReady(true)}
          />
        </div>
      ) : null}
    </div>
  );
}
