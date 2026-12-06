// Nav and footer destinations. Swap hrefs here only.
// Anchors use '/#…' so they work on every page: on '/' the link stays on the page and Lenis
// scrolls to the section; from /check or /result it goes to '/' and lands on the section.
// Plan P7 points Accuracy at an /accuracy page later.

// Hidden until the /learn page ships in P6 (plan.md): add it back to NAV_LINKS then.
export const LEARN_LINK = { label: 'Learn', href: '/learn' } as const;

export const NAV_LINKS = [
  { label: 'How it works', href: '/#how-it-works' },
  { label: 'Accuracy', href: '/#accuracy' },
] as const;

export const CHECK_HREF = '/check';

// Footer "Trust" column. Privacy (P5) and Sources are hidden until their pages exist; the column
// is not rendered while this is empty. Add { label, href } entries here when they ship.
export const TRUST_LINKS: readonly { label: string; href: string }[] = [];
