/**
 * Copy for the "Anatomy of a scam" story (design.md §7.3). ParcelGo is a FICTIONAL brand:
 * never swap in a real company. `mark` ties a phrase to its annotation card.
 */
export type MarkKey = 'time' | 'fee' | 'link';

export type MessageSegment = { text: string; mark?: MarkKey };

export const MESSAGE: MessageSegment[] = [
  { text: 'ParcelGo: Your parcel is on hold due to unpaid customs fee (' },
  { text: '$1.99', mark: 'fee' },
  { text: '). Pay ' },
  { text: 'within 2 hours', mark: 'time' },
  { text: ' or it will be returned: ' },
  { text: 'parcelgo-redelivery.help/pay', mark: 'link' },
];

export const MESSAGE_TEXT = MESSAGE.map((s) => s.text).join('');

export type FlagCard = {
  mark: MarkKey;
  severity: 'suspicious' | 'high';
  title: string;
  body: string;
};

/** In the order they appear in the story (not the order they appear in the text). */
export const CARDS: FlagCard[] = [
  {
    mark: 'time',
    severity: 'suspicious',
    title: 'Pressure to act fast',
    body: "Scammers rush you so you don't stop to check.",
  },
  {
    mark: 'fee',
    severity: 'suspicious',
    title: 'Small fee, big catch',
    body: 'A tiny payment is how they get your card details.',
  },
  {
    mark: 'link',
    severity: 'high',
    title: 'Look-alike link',
    body: "Not the company's real website. Registered 3 days ago.",
  },
];

export const LINK_FAKE = 'parcelgo-redelivery.help';
export const LINK_REAL = 'parcelgo.com';

export const RESULT = {
  summary:
    "This message rushes you to pay a small fee through a link that isn't the company's real website.",
  steps: [
    "Don't open the link or enter any card details.",
    "Check the parcel in the courier's own app, or on the website you already use.",
  ],
};
