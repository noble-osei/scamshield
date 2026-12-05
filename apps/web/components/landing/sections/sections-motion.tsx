'use client';

import { useEffect } from 'react';

/**
 * Tiny, GSAP-free: turns on the sections' motion (unless reduced motion), blurs each H2 in
 * once as it enters the viewport, and marks each micro-demo in view so its loop only runs
 * while visible. With reduced motion or no JS the sections stay in their static state.
 */
export function SectionsMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-sections]');
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');

    let h2Observer: IntersectionObserver | undefined;
    let demoObserver: IntersectionObserver | undefined;

    const enable = () => {
      root.dataset.motion = 'on';
      h2Observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            (e.target as HTMLElement).dataset.in = '';
            h2Observer?.unobserve(e.target);
          }
        },
        { rootMargin: '0px 0px -12% 0px' },
      );
      root.querySelectorAll('[data-h2]').forEach((el) => h2Observer?.observe(el));

      demoObserver = new IntersectionObserver((entries) => {
        for (const e of entries) {
          (e.target as HTMLElement).dataset.inview = String(e.isIntersecting);
        }
      });
      root.querySelectorAll('[data-demo]').forEach((el) => demoObserver?.observe(el));
    };

    const disable = () => {
      h2Observer?.disconnect();
      demoObserver?.disconnect();
      delete root.dataset.motion;
      root.querySelectorAll<HTMLElement>('[data-demo]').forEach((el) => delete el.dataset.inview);
    };

    const sync = () => {
      disable();
      if (!mq.matches) enable();
    };
    sync();
    mq.addEventListener('change', sync);
    return () => {
      mq.removeEventListener('change', sync);
      disable();
    };
  }, []);

  return null;
}
