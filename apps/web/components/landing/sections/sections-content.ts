/**
 * Copy for the landing sections below the story (design.md §8.4-8.8), kept as data so the
 * wording rules can be tested. Product rules: never "safe" (except the quoted refusal below),
 * never certify an organisation, risk levels are only low | suspicious | high.
 */
export type BentoKey = 'messages' | 'links' | 'screenshots' | 'jobs' | 'investments';

export const BENTO: { key: BentoKey; title: string; body: string }[] = [
  {
    key: 'messages',
    title: 'Messages & emails',
    body: 'Texts, WhatsApp messages and emails. We quote the exact words that raised each flag, so you can see for yourself.',
  },
  {
    key: 'links',
    title: 'Links',
    body: 'Where a link really leads, how new its domain is, and whether it imitates a brand you know.',
  },
  {
    key: 'screenshots',
    title: 'Screenshots',
    body: 'Upload what you were sent. We read the text in the image and point at the part that worries us.',
  },
  {
    key: 'jobs',
    title: 'Job offers',
    body: 'A fee to apply, pay that is far too good for the role, an "interview" held entirely in chat.',
  },
  {
    key: 'investments',
    title: 'Investments',
    body: 'Fixed monthly returns, pressure to bring in friends, and firms an official list has flagged.',
  },
];

export const HOW_STEPS: {
  n: string;
  title: string;
  body: string;
  points?: string[];
  note?: string;
}[] = [
  {
    n: '01',
    title: 'Rules that know scam patterns',
    body: 'A written catalogue of patterns like "asks for a one-time code" or "fee before a job starts" is matched against your text. Every match points at the words that triggered it.',
  },
  {
    n: '02',
    title: 'Link intelligence',
    body: 'Each link is checked without opening the page.',
    points: [
      'Follows redirects to the real destination',
      'Looks up how recently the domain was registered',
      'Spots look-alikes of well-known brands',
      'Checks Google Safe Browsing lists',
    ],
    note: 'A link missing from those lists can still be harmful.',
  },
  {
    n: '03',
    title: 'AI that must show its evidence',
    body: "The AI has to quote the exact words behind every flag. If the quote isn't in your message, the flag is thrown away.",
  },
];

export const HOW_CLOSING =
  'Built on public advisories from cybersecurity authorities and regulators.';
export const REGIONS = ['Global', 'Ghana'];

/** The ONLY place the word appears, as a quoted refusal. */
export const HONEST_HEADLINE = 'We never say ‘safe’.';

export const HONEST_LEVELS: { level: 'low' | 'suspicious' | 'high'; body: string }[] = [
  {
    level: 'low',
    body: 'We found no strong warning signs. That is not a promise: scammers change their wording all the time.',
  },
  {
    level: 'suspicious',
    body: 'Some signs match known scams, but not enough to be sure. Pause, and check with the sender another way.',
  },
  {
    level: 'high',
    body: "Several strong signs. Don't pay, click or reply.",
  },
];

export const HONEST_CONFIDENCE =
  'Confidence is separate from risk. It tells you how much evidence backed the verdict, so a "Suspicious" result with low confidence means: look closer yourself.';

export const HONEST_NO_CERTIFY =
  'We never certify a company. We can tell you what we found in a message. We only call an organisation fraudulent when an official list says so, and then we link to it.';

export const PRIVACY_BULLETS = [
  'No sign-up to check something.',
  'Your text goes to our AI provider to be analysed. Screenshots are processed in memory, never written to disk, and stripped of hidden metadata first.',
  'We keep a redacted copy only when you sign in to keep a history: phone numbers, emails and card numbers are removed first.',
];

export const FINAL_CTA = { heading: 'Got something suspicious?', button: 'Check it now' };
