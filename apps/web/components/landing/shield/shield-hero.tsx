'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { setClockLogger } from '../../motion/scroll-clock';
import { decideShield, detectShieldEnv } from './eligibility';
import { isShieldDebug, monitorFrameRate, readForcePoster, writeForcePoster } from './fps-guard';
import { startHeroMotion, type HeroMotion } from './hero-motion';
import {
  CROSSFADE_EASING,
  CROSSFADE_MS,
  createMotionState,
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
 * mobile / reduced-motion / low-power devices ever get). On capable desktops the poster gets the
 * same float and pointer tilt as the 3D scene from first paint (CSS transform, no three.js), so it
 * is never frozen. The scene is imported right after hydration (never waiting for `load`),
 * compiles its shaders and warms up at opacity 0 over the poster, reading the same motion state,
 * then fades in over 400 ms and eases its spin in. If it is not ready 8 s after the import
 * started (on-screen time), the live poster stays for this page view.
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
  const startAt = useRef(0);
  const motion = useRef(createMotionState());
  const heroMotion = useRef<HeroMotion | null>(null);
  const posterImg = useRef<HTMLImageElement>(null);
  const deadline = useRef<ReadyDeadline | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const visibleRef = useRef(true);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    if (isShieldDebug(window.location.search))
      setClockLogger((event, detail) => console.info('[shield]', { clock: event, ...detail }));
    const next = readMode(true);
    if (next === 'poster') return;
    let expired = false;
    // State is only set from scheduled callbacks (never synchronously in the effect).
    const start = () => {
      // Re-check: the viewport or motion preference may have changed while we waited.
      // The explicit capture mode bypasses eligibility on purpose.
      if (expired || readMode() === 'poster') return;
      startAt.current = performance.now();
      if (next !== 'capture') {
        deadline.current = startReadyDeadline(giveUp);
        if (!visibleRef.current) deadline.current.pause();
      }
      setMode(next);
      setMounted(true);
    };
    const giveUp = () => {
      debugLog({ mode: 'poster', rule: 'not-ready-in-8s-after-import' });
      expired = true;
      setMounted(false);
      setReady(false);
      setPosterGone(false);
    };
    const w = window as unknown as IdleWindow;
    let raf: number | undefined;
    let idle: number | undefined;
    let timer: number | undefined;
    if (next === 'capture') {
      timer = window.setTimeout(start, 0);
    } else {
      // Poster motion from first paint; the import starts after the first frame, then idle.
      const img = posterImg.current;
      const el = box.current;
      if (img && el) {
        heroMotion.current = startHeroMotion({
          state: motion.current,
          box: el,
          poster: img,
          isEligible: () => readMode() === '3d',
          isActive: () => visibleRef.current,
        });
      }
      raf = requestAnimationFrame(() => {
        if (w.requestIdleCallback) idle = w.requestIdleCallback(start, { timeout: 300 });
        else timer = window.setTimeout(start, 100);
      });
    }
    return () => {
      if (raf !== undefined) cancelAnimationFrame(raf);
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
      if (timer !== undefined) clearTimeout(timer);
      deadline.current?.cancel();
      heroMotion.current?.stop();
      heroMotion.current = null;
    };
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => {
      const inView = entry?.isIntersecting ?? true;
      setVisible(inView);
      // The readiness budget only counts time the hero is on-screen.
      if (inView) deadline.current?.resume();
      else deadline.current?.pause();
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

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
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    window.addEventListener('resize', recheck);
    mq.addEventListener('change', recheck);
    return () => {
      window.removeEventListener('resize', recheck);
      mq.removeEventListener('change', recheck);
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
        // A slow device gets a static poster: stop the CSS motion too.
        heroMotion.current?.stop();
        heroMotion.current = null;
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
      importToRevealMs: Math.round(performance.now() - startAt.current),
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
        ref={posterImg}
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
            motion={motion}
            onReady={mode === 'capture' ? () => setReady(true) : handleReady}
          />
        </div>
      ) : null}
    </div>
  );
}
