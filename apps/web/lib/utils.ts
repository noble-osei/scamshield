import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Our custom font-size tokens (globals.css @theme) must be known as sizes, or
// twMerge treats e.g. `text-body` as a colour and a later colour class drops it.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['display', 'h2', 'h3', 'body', 'small', 'code'],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
