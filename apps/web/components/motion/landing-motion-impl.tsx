'use client';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import Lenis from 'lenis';
import { attachClock } from './scroll-clock';

gsap.registerPlugin(ScrollTrigger, useGSAP);

export default function LandingMotionImpl() {
  useGSAP(() => {
    const mm = gsap.matchMedia();

    // Reduced motion: no smooth scroll, no scroll-linked effects (CSS handles the fade).
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      const lenis = // allowNestedScroll: a textarea (the hero checker) takes the wheel only when it can scroll in
        // that direction; otherwise Lenis smooths the page. `data-lenis-prevent` on it made Lenis drop
        // every wheel event over the box, so the page then scrolled natively, out of step with Lenis.
        new Lenis({ anchors: true, allowNestedScroll: true });
      lenis.on('scroll', ScrollTrigger.update);
      // One clock (scroll-clock.ts): Lenis steps first, then everything that follows scroll (poster
      // motion, the 3D scene) runs in this same tick and reads the value Lenis just produced.
      const clock = attachClock();
      const tick = (time: number) => {
        lenis.raf(time * 1000);
        clock.frame(time * 1000, lenis.scroll);
      };
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);

      // Hero exit (design.md §7.1): headline recedes while the shield comes forward. Only opacity
      // and transform animate: the blur is a static copy that the sharp headline cross-fades into.
      gsap
        .timeline({
          scrollTrigger: {
            trigger: '[data-hero]',
            start: 'top top',
            end: '60% top',
            scrub: true,
          },
        })
        .to('[data-hero-exit]', { scale: 0.96, duration: 1, ease: 'none' }, 0)
        // Sharp → blurred by halfway (the original looked ~0.6 opaque, blur 4px, there), then the
        // blurred copy fades on to 0.2.
        .to('[data-hero-sharp]', { opacity: 0, duration: 0.5, ease: 'none' }, 0)
        .to('[data-hero-blur]', { opacity: 0.6, duration: 0.5, ease: 'none' }, 0)
        .to('[data-hero-blur]', { opacity: 0.2, duration: 0.5, ease: 'none' }, 0.5)
        .fromTo('[data-hero-forward]', { scale: 1 }, { scale: 1.06, duration: 1, ease: 'none' }, 0);

      return () => {
        gsap.ticker.remove(tick);
        lenis.destroy();
        clock.detach();
      };
    });
  });

  return null;
}
