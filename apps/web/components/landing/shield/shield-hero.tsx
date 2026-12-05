'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { decideShield, detectShieldEnv } from './eligibility';
import { isShieldDebug, monitorFrameRate, readForcePoster, writeForcePoster } from './fps-guard';
import {
  CROSSFADE_EASING,
  CROSSFADE_MS,
  revealMode,
  startReadyDeadline,
  type ReadyDeadline,
} from './motion';
import type { ReadyInfo } from './shield-scene';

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
 * scene is imported right after `load`, compiles its shaders and warms up at opacity 0 over the
 * poster (same pose, camera and size), then fades in over 400 ms and eases its motion in.
 * If it is not ready 2.5 s after `load`, the poster stays for this page view.
 */
export function ShieldHero({ className = '' }: { className?: string }) {
  const [mode, setMode] = useState<Mode>('poster');
  const [mounted, setMounted] = useState(false);
  const [ready, setReady] = useState(false);
  // 'overlay': canvas fades in over an opaque poster; 'dissolve': both cross-fade (user scrolled).
  const [fade, setFade] = useState<'overlay' | 'dissolve'>('overlay');
  // The poster is removed from view only after the canvas has fully faded in.
  const [posterGone, setPosterGone] = useState(false);
  const [visible, setVisible] = useState(true);
  const loadAt = useRef(0);
  const deadline = useRef<ReadyDeadline | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const visibleRef = useRef(true);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    const next = readMode(true);
    if (next === 'poster') return;
    let expired = false;
    // State is only set from scheduled callbacks (never synchronously in the effect).
    const start = () => {
      // Re-check: the viewport or motion preference may have changed while we waited.
      // The explicit capture mode bypasses eligibility on purpose.
      if (expired || readMode() === 'poster') return;
      setMode(next);
      setMounted(true);
    };
    const giveUp = () => {
      debugLog({ mode: 'poster', rule: 'not-ready-in-2.5s-after-load' });
      expired = true;
      setMounted(false);
      setReady(false);
      setPosterGone(false);
    };
    const w = window as unknown as IdleWindow;
    let idle: number | undefined;
    let timer: number | undefined;
    const afterLoad = () => {
      loadAt.current = performance.now();
      if (next === 'capture') {
        timer = window.setTimeout(start, 0);
        return;
      }
      deadline.current = startReadyDeadline(giveUp);
      if (w.requestIdleCallback) idle = w.requestIdleCallback(start, { timeout: 500 });
      else timer = window.setTimeout(start, 100);
    };
    if (document.readyState === 'complete') afterLoad();
    else window.addEventListener('load', afterLoad, { once: true });
    return () => {
      window.removeEventListener('load', afterLoad);
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
      if (timer !== undefined) clearTimeout(timer);
      deadline.current?.cancel();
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
        setPosterGone(false);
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
      // The scene may drop its render scale in its first second; measure after that settles.
      warmupMs: 1500,
      onDone: (fps, slow) => {
        debugLog({ measuredFps: Math.round(fps), slow });
        if (!slow) return;
        writeForcePoster();
        setMounted(false);
        setReady(false);
        setPosterGone(false);
      },
    });
  }, [mounted, ready, mode]);

  const live = mounted && ready;
  const handleReady = (info: ReadyInfo) => {
    deadline.current?.markReady();
    const scrolled = (() => {
      const hero = document.querySelector<HTMLElement>('[data-hero]');
      return Math.min(window.scrollY / ((hero?.offsetHeight ?? window.innerHeight) * 0.6), 1);
    })();
    setFade(revealMode(scrolled));
    debugLog({
      loadToRevealMs: Math.round(performance.now() - loadAt.current),
      dpr: info.dpr,
      reveal: revealMode(scrolled),
    });
    setReady(true);
  };
  const crossfade = `opacity ${CROSSFADE_MS}ms ${CROSSFADE_EASING}`;

  return (
    <div
      ref={box}
      aria-hidden="true"
      // The scene owns its own exit motion once it is live (design.md §7.2).
      {...(live && posterGone ? {} : { 'data-hero-forward': true })}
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
        style={{ transition: fade === 'dissolve' ? crossfade : 'none' }}
        className={`absolute inset-0 size-full object-contain ${live && (fade === 'dissolve' || posterGone) ? 'opacity-0' : 'opacity-100'}`}
      />
      {mounted ? (
        <div
          className="absolute inset-0"
          data-shield-canvas
          style={{
            opacity: mode === 'capture' || live ? 1 : 0,
            transition: mode === 'capture' ? 'none' : crossfade,
          }}
          onTransitionEnd={() => {
            if (live) setPosterGone(true);
          }}
        >
          <ShieldScene
            active={visible}
            poster={mode === 'capture'}
            revealed={live}
            onReady={mode === 'capture' ? () => setReady(true) : handleReady}
          />
        </div>
      ) : null}
    </div>
  );
}
