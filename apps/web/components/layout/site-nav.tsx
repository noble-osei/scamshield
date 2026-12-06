'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { Logo } from '../brand/logo';
import { HashScroll } from './hash-scroll';
import { CHECK_HREF, NAV_LINKS } from './nav-links';

const linkClass =
  'rounded-control px-3 py-2 text-small font-medium text-text-muted transition-colors duration-[180ms] ease-out hover:text-text';
const ctaClass =
  'inline-flex h-10 items-center justify-center rounded-control bg-accent px-4 text-small font-medium text-accent-ink transition-opacity duration-[180ms] hover:opacity-90';

export function SiteNav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const solid = scrolled || open;

  return (
    <>
      <HashScroll />
      <header
        className={`fixed inset-x-0 top-0 z-50 border-b transition-[background-color,border-color,backdrop-filter] duration-300 ${
          solid ? 'border-border bg-bg/80 backdrop-blur-md' : 'border-transparent bg-transparent'
        }`}
      >
        <nav
          aria-label="Main"
          className="mx-auto flex h-(--nav-h) max-w-content items-center justify-between px-(--gutter)"
        >
          <Link href="/" aria-label="ScamShield home" className="rounded-control">
            <Logo />
          </Link>

          <ul className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((l) => (
              <li key={l.label}>
                <a href={l.href} className={linkClass}>
                  {l.label}
                </a>
              </li>
            ))}
            <li className="ml-3">
              <a href={CHECK_HREF} className={ctaClass}>
                Check now
              </a>
            </li>
          </ul>

          <button
            ref={buttonRef}
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-control text-text md:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={20} strokeWidth={1.5} /> : <Menu size={20} strokeWidth={1.5} />}
          </button>
        </nav>

        {open && (
          <div
            id="mobile-menu"
            className="max-h-[calc(100dvh-var(--nav-h))] overflow-y-auto border-t border-border bg-bg/95 md:hidden"
          >
            <ul className="mx-auto flex max-w-content flex-col gap-1 px-(--gutter) py-4">
              {NAV_LINKS.map((l) => (
                <li key={l.label}>
                  <a
                    href={l.href}
                    className="block rounded-control px-3 py-3 text-body text-text"
                    onClick={() => setOpen(false)}
                  >
                    {l.label}
                  </a>
                </li>
              ))}
              <li className="pt-2">
                <a
                  href={CHECK_HREF}
                  className={`${ctaClass} w-full`}
                  onClick={() => setOpen(false)}
                >
                  Check now
                </a>
              </li>
            </ul>
          </div>
        )}
      </header>
    </>
  );
}
