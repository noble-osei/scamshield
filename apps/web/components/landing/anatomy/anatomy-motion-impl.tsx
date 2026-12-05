'use client';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const NO_MOTION = '(prefers-reduced-motion: no-preference)';
const PIN = `(min-width: 1024px) and (min-height: 560px) and ${NO_MOTION}`;
const FLOW = `(max-width: 1023px) and ${NO_MOTION}, (max-height: 559px) and ${NO_MOTION}`;

const HIDDEN_BG = '0% 100%, 0% 2px';
const SHOWN_BG = '100% 100%, 100% 2px';
const SHOWN = { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' } as const;

export default function AnatomyMotionImpl() {
  useGSAP(() => {
    const root = document.querySelector<HTMLElement>('[data-anatomy]');
    if (!root) return;
    const q = gsap.utils.selector(root);
    const one = (sel: string): HTMLElement => {
      const el = q(sel)[0] as HTMLElement | undefined;
      if (!el) throw new Error(`Anatomy: missing ${sel}`);
      return el;
    };

    const words = q('[data-w]');
    const markTime = one('[data-mark="time"]');
    const markFee = one('[data-mark="fee"]');
    const markLink = one('[data-mark="link"]');
    const marks = [markTime, markFee, markLink];
    const linkFake = one('[data-link-fake]');
    const cardTime = one('[data-card="time"]');
    const cardFee = one('[data-card="fee"]');
    const cardLink = one('[data-card="link"]');
    const cards = [cardTime, cardFee, cardLink];
    const linkReal = one('[data-link-real]');
    const result = one('[data-result]');
    const band = one('[data-band]');
    const cta = one('[data-cta]');
    const intro = one('[data-intro]');
    const h2 = one('[data-h2]');

    /** Rewinds the (default) final state to the "before" state. Reverted by matchMedia. */
    const hideAll = () => {
      gsap.set(words, { opacity: 0 });
      gsap.set([...marks, linkFake], { backgroundSize: HIDDEN_BG });
      gsap.set(cards, { opacity: 0, y: 24, filter: 'blur(6px)' });
      gsap.set(linkReal, { opacity: 0, y: -22 });
      gsap.set(result, { opacity: 0, y: 24, filter: 'blur(6px)' });
      gsap.set(band, { opacity: 0 });
      gsap.set(cta, { opacity: 0, y: 12 });
    };

    const sweep = (el: Element, at: number | string, tl: gsap.core.Timeline, d = 0.8) =>
      tl.to(el, { backgroundSize: SHOWN_BG, duration: d, ease: 'none' }, at);

    const blurInH2 = () =>
      gsap.fromTo(
        h2,
        { opacity: 0, filter: 'blur(6px)', y: 8 },
        {
          opacity: 1,
          filter: 'blur(0px)',
          y: 0,
          duration: 0.6,
          ease: 'power3.out',
          scrollTrigger: { trigger: h2, start: 'top 85%', once: true },
        },
      );

    const mm = gsap.matchMedia();

    mm.add(PIN, () => {
      root.dataset.mode = 'pin';
      hideAll();
      blurInH2();

      const tl = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: {
          trigger: root,
          start: 'top top+=64',
          end: '+=300%',
          pin: true,
          scrub: 0.5,
          anticipatePin: 1,
          invalidateOnRefresh: true,
        },
      });

      // 1. The message types in; the right side asks "Looks routine, right?"
      tl.to(words, { opacity: 1, duration: 0.2, stagger: 0.06 }, 0);
      // 2. "within 2 hours": amber sweep + card
      tl.to(intro, { opacity: 0.4, duration: 0.6 }, 2.2);
      sweep(markTime, 2.2, tl);
      tl.to(cardTime, { ...SHOWN, duration: 0.8 }, 2.4);
      // 3. "$1.99": sweep + card
      sweep(markFee, 4, tl);
      tl.to(cardFee, { ...SHOWN, duration: 0.8 }, 4.2);
      // 4. The link: highlight, then it splits apart into fake vs real
      sweep(markLink, 5.8, tl);
      tl.to(cardLink, { ...SHOWN, duration: 0.8 }, 6);
      sweep(linkFake, 6.2, tl, 0.6);
      tl.to(linkReal, { opacity: 1, y: 0, duration: 0.8 }, 6.6);
      // 5. Everything collapses into the result card: HIGH RISK
      tl.to(cards, { opacity: 0, scale: 0.94, y: -14, duration: 0.7, stagger: 0.1 }, 7.9);
      tl.to(result, { ...SHOWN, duration: 0.8 }, 8.3);
      tl.to(band, { opacity: 1, duration: 0.8 }, 8.5);
      // 6. CTA, then the pin releases
      tl.to(cta, { opacity: 1, y: 0, duration: 0.5 }, 9.3);
      tl.to({}, { duration: 0.2 }, 9.8);

      // Keyboard path: Tab can reach the CTA link while the timeline hasn't revealed it yet
      // (opacity-0 elements stay focusable). Focusing it jumps to the end of the pin, which
      // plays the reveal, so the focus ring is never on an invisible control.
      const st = tl.scrollTrigger;
      const onCtaFocus = () => {
        if (st) st.scroll(st.end);
      };
      cta.addEventListener('focusin', onCtaFocus);

      return () => {
        cta.removeEventListener('focusin', onCtaFocus);
        delete root.dataset.mode;
      };
    });

    mm.add(FLOW, () => {
      hideAll();
      blurInH2();

      // The phone plays once when it scrolls into view: type in, then each phrase highlights.
      const play = gsap.timeline({
        defaults: { ease: 'power2.out' },
        scrollTrigger: { trigger: one('[data-bubble]'), start: 'top 85%', once: true },
      });
      play.to(words, { opacity: 1, duration: 0.2, stagger: 0.04 });
      marks.forEach((m, i) => sweep(m, i === 0 ? '+=0.1' : '>-0.1', play, 0.6));

      // Cards, result and CTA reveal as they enter (blur-in, same signature as the H2s).
      const reveal = (el: HTMLElement, extra?: () => void) =>
        gsap.to(el, {
          ...SHOWN,
          duration: 0.6,
          ease: 'power3.out',
          scrollTrigger: { trigger: el, start: 'top 88%', once: true, onEnter: extra },
        });
      // The map keys follow the story order of CARDS: time, fee, link.
      cards.forEach((c) => reveal(c));
      reveal(result, () => gsap.to(band, { opacity: 1, duration: 0.8, delay: 0.2 }));
      gsap.to(cta, {
        opacity: 1,
        y: 0,
        duration: 0.5,
        ease: 'power3.out',
        scrollTrigger: { trigger: cta, start: 'top 92%', once: true },
      });
      gsap.to(linkReal, {
        opacity: 1,
        y: 0,
        duration: 0.6,
        delay: 0.3,
        scrollTrigger: { trigger: linkReal, start: 'top 90%', once: true },
      });
      sweep(
        linkFake,
        0,
        gsap.timeline({ scrollTrigger: { trigger: linkFake, start: 'top 90%', once: true } }),
        0.6,
      );
    });

    void document.fonts?.ready.then(() => ScrollTrigger.refresh());
    return () => mm.revert();
  });

  return null;
}
