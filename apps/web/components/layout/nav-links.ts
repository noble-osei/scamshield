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
