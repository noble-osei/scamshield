'use client';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger, useGSAP);

export default function LandingMotionImpl() {
  useGSAP(() => {
    const mm = gsap.matchMedia();

    // Reduced motion: no smooth scroll, no scroll-linked effects (CSS handles the fade).
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      const lenis = new Lenis({ anchors: true });
      lenis.on('scroll', ScrollTrigger.update);
      const tick = (time: number) => lenis.raf(time * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);

      // Hero exit (design.md §7.1): headline recedes while the shield comes forward.
      gsap
        .timeline({
          scrollTrigger: {
            trigger: '[data-hero]',
            start: 'top top',
            end: '60% top',
            scrub: true,
          },
        })
        .to('[data-hero-exit]', { scale: 0.96, filter: 'blur(8px)', opacity: 0.2, ease: 'none' }, 0)
        .fromTo('[data-hero-forward]', { scale: 1 }, { scale: 1.06, ease: 'none' }, 0);

      return () => {
        gsap.ticker.remove(tick);
        lenis.destroy();
      };
    });
  });

  return null;
}
