import { Geist, Geist_Mono, Instrument_Serif } from 'next/font/google';

// All three load through next/font/google: files are downloaded at build time, subset to Latin and
// served from our own domain (no request to Google at runtime). Geist is a variable font, so
// Medium/Semibold come from CSS font-weight. `adjustFontFallback` (default on) sizes the system
// fallback to match, so the swap does not shift layout.
//
// Only Geist Sans is preloaded: it paints every page. Mono (the content panel, placeholders and
// codes) and Instrument Serif (landing display text) load when first used.
export const fontSans = Geist({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-geist-sans',
});

export const fontMono = Geist_Mono({
  subsets: ['latin'],
  display: 'swap',
  preload: false,
  variable: '--font-geist-mono',
});

export const fontSerif = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  display: 'swap',
  preload: false,
  variable: '--font-instrument-serif',
});

export const fontVariables = `${fontSans.variable} ${fontMono.variable} ${fontSerif.variable}`;
