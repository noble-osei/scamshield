'use client';

import { useEffect } from 'react';

const QUIET_MS = 3000;
const MAX_MS = 9000;

/**
 * Arriving on `/#section` from another page: the browser jumps to the section before the landing
 * page's pinned scroll story adds its height, so the section ends up off screen. Keep the section
 * aligned while the page height settles, and stop as soon as the person scrolls or the page is quiet.
 */
export function HashScroll() {
  useEffect(() => {
    let id: string;
    try {
      id = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return; // malformed percent-encoding (e.g. /#%): nothing to align to
    }
    if (!id) return;

    const align = () => {
      const el = document.getElementById(id);
      if (!el) return;
      // On phones the section's top padding (48 px) is smaller than the fixed header, so clear it.
      const header = window.matchMedia('(max-width: 767px)').matches
        ? (document.querySelector('header')?.getBoundingClientRect().height ?? 0)
        : 0;
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - header });
    };

    let quiet: ReturnType<typeof setTimeout>;
    const stop = () => {
      clearTimeout(quiet);
      clearTimeout(cap);
      observer.disconnect();
      for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
        window.removeEventListener(e, stop);
      }
    };
    const observer = new ResizeObserver(() => {
      align();
      clearTimeout(quiet);
      quiet = setTimeout(stop, QUIET_MS);
    });
    const cap = setTimeout(stop, MAX_MS);

    observer.observe(document.documentElement);
    quiet = setTimeout(stop, QUIET_MS);
    for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
      window.addEventListener(e, stop, { passive: true });
    }
    return stop;
  }, []);

  return null;
}
