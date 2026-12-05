import { Instrument_Serif } from 'next/font/google';
import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';

// Geist ships variable weights, so Medium/Semibold come from CSS font-weight.
// `geist` fonts already use display: swap and expose these CSS variables:
//   GeistSans -> --font-geist-sans, GeistMono -> --font-geist-mono
export const fontSans = GeistSans;
export const fontMono = GeistMono;

export const fontSerif = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-instrument-serif',
});

export const fontVariables = `${fontSans.variable} ${fontMono.variable} ${fontSerif.variable}`;
