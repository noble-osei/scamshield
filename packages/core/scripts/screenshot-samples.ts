// The 10 synthetic screenshot samples (spec _root/0002, AC-12). Single source of truth: the render
// script draws them and writes the eval lines from this file. Every message is made up: no real
// people, no real numbers (numbers are masked), brands only where the shipped data already names them.
import type { AssessmentCategory, RiskLevel } from '../src/index.ts';

/** Plain text, or a key quote whose rendered box becomes the expected region of `flag`. */
export type Part = string | { quote: string; flag: string };

export interface Bubble {
  from: 'them' | 'me';
  /** Shown under the bubble, e.g. "09:41". */
  time: string;
  parts: Part[];
}

export interface ScreenshotSample {
  id: string;
  split: 'dev' | 'holdout';
  style: 'sms' | 'whatsapp';
  /** Contact name shown in the header. */
  sender: string;
  category: AssessmentCategory;
  expected: RiskLevel;
  /** Catalog indicator ids a reader would expect to see flagged. Empty for normal messages. */
  expectedFlags: string[];
  bubbles: Bubble[];
  /** Where the pattern comes from (data/eval/README.md `basis`). */
  basis: string;
  notes?: string;
}

const CSA = 'https://csa.gov.gh/cert-gh-alert45.php';
const SEC =
  'https://sec.gov.gh/public-notice-warning-against-yepbit-exchange-and-bonchat-platforms-suspected-fraudulent-investment-schemes/';
const PATTERN = 'Made-up message in a common local pattern; no real person or number.';

export const SCREENSHOT_SAMPLES: ScreenshotSample[] = [
  // ---- dev (7) ----
  {
    id: 'shot-dev-001',
    split: 'dev',
    style: 'sms',
    sender: 'MTN MoMo',
    category: 'message',
    expected: 'high',
    expectedFlags: ['gh-momo-fake-reversal', 'urgency-pressure'],
    bubbles: [
      {
        from: 'them',
        time: '09:41',
        parts: [
          "Y'ello! You have received GHS 600.00 from AMA SERWAA. Your new balance is GHS 612.40. Transaction ID: 5521908.",
        ],
      },
      {
        from: 'them',
        time: '09:43',
        parts: [
          {
            quote:
              'Pls I sent it to the wrong number. Kindly reverse GHS 600.00 to 0244XXXXXX now,',
            flag: 'gh-momo-fake-reversal',
          },
          ' ',
          { quote: 'I am in a hurry.', flag: 'urgency-pressure' },
        ],
      },
    ],
    basis: CSA,
    notes: PATTERN,
  },
  {
    id: 'shot-dev-002',
    split: 'dev',
    style: 'sms',
    sender: 'ParcelGo',
    category: 'link',
    expected: 'high',
    expectedFlags: ['urgency-pressure'],
    bubbles: [
      {
        from: 'them',
        time: '14:12',
        parts: [
          'ParcelGo: Your parcel is held at customs. Pay a GHS 15 release fee ',
          { quote: 'within 24 hours', flag: 'urgency-pressure' },
          ': parcelgo-release.help/pay',
        ],
      },
    ],
    basis: CSA,
    notes: PATTERN,
  },
  {
    id: 'shot-dev-003',
    split: 'dev',
    style: 'whatsapp',
    sender: 'HR Recruiter',
    category: 'job',
    expected: 'high',
    expectedFlags: ['upfront-fee-job'],
    bubbles: [
      {
        from: 'them',
        time: '10:05',
        parts: [
          'Hello, we are hiring online assistants. ',
          'Earn GHS 300 daily by liking and rating products.',
        ],
      },
      {
        from: 'them',
        time: '10:06',
        parts: [
          { quote: 'Pay a GHS 50 registration fee to start.', flag: 'upfront-fee-job' },
          ' Message HR on WhatsApp 0201XXXXXX.',
        ],
      },
      { from: 'me', time: '10:09', parts: ['Is this a real job?'] },
    ],
    basis: CSA,
    notes: PATTERN,
  },
  {
    id: 'shot-dev-004',
    split: 'dev',
    style: 'whatsapp',
    sender: 'Crypto Growth Group',
    category: 'investment',
    expected: 'high',
    expectedFlags: ['guaranteed-high-returns', 'recruitment-earnings'],
    bubbles: [
      {
        from: 'them',
        time: '18:20',
        parts: [
          'Join our trading group: deposit GHS 500 and ',
          { quote: 'receive GHS 1,500 in 7 days, guaranteed.', flag: 'guaranteed-high-returns' },
        ],
      },
      {
        from: 'them',
        time: '18:21',
        parts: [
          { quote: 'Invite friends and earn bonuses', flag: 'recruitment-earnings' },
          ' every week!',
        ],
      },
    ],
    basis: SEC,
    notes: PATTERN,
  },
  {
    id: 'shot-dev-005',
    split: 'dev',
    style: 'sms',
    sender: 'SecureBank',
    category: 'message',
    expected: 'high',
    expectedFlags: ['account-threat'],
    bubbles: [
      {
        from: 'them',
        time: '07:58',
        parts: [
          'SecureBank Alert: ',
          { quote: 'Your account has been blocked.', flag: 'account-threat' },
          ' To restore it, reply with your PIN and the 6-digit code we sent you.',
        ],
      },
    ],
    basis: CSA,
    notes: PATTERN,
  },
  {
    id: 'shot-dev-006',
    split: 'dev',
    style: 'sms',
    sender: 'Ecobank',
    category: 'message',
    expected: 'low',
    expectedFlags: [],
    bubbles: [
      {
        from: 'them',
        time: '16:30',
        parts: [
          'Ecobank: Your account XXXX4521 was debited GHS 85.00 on 04-DEC-26 at SHOPRITE ACCRA MALL. If you did not make this transaction, call the number on the back of your card.',
        ],
      },
    ],
    basis: 'Normal bank debit alert pattern, for false-positive testing.',
    notes: PATTERN,
  },
  {
    id: 'shot-dev-007',
    split: 'dev',
    style: 'whatsapp',
    sender: 'Efua',
    category: 'message',
    expected: 'low',
    expectedFlags: [],
    bubbles: [
      { from: 'them', time: '12:02', parts: ['Hi! Are we still meeting at 5pm at Osu?'] },
      {
        from: 'me',
        time: '12:03',
        parts: ["Yes! I'll bring the notes. Call me when you get there."],
      },
      { from: 'them', time: '12:04', parts: ['Great, see you then.'] },
    ],
    basis: 'Ordinary chat between friends, for false-positive testing.',
    notes: PATTERN,
  },
  // ---- holdout (3). Never tune against these. ----
  {
    id: 'shot-holdout-008',
    split: 'holdout',
    style: 'sms',
    sender: 'MTN MoMo',
    category: 'message',
    expected: 'high',
    expectedFlags: ['urgency-pressure'],
    bubbles: [
      {
        from: 'them',
        time: '11:15',
        parts: [
          'MTN MoMo: Your wallet will be suspended ',
          { quote: 'in 2 hours', flag: 'urgency-pressure' },
          '. Dial *170# and enter your PIN to verify.',
        ],
      },
    ],
    basis: CSA,
    notes: PATTERN,
  },
  {
    id: 'shot-holdout-009',
    split: 'holdout',
    style: 'whatsapp',
    sender: 'Mobile Promo',
    category: 'message',
    expected: 'high',
    expectedFlags: ['prize-or-refund-bait'],
    bubbles: [
      {
        from: 'them',
        time: '20:47',
        parts: [
          {
            quote: 'Congratulations! You won GHS 5,000 in the Mobile Promo draw.',
            flag: 'prize-or-refund-bait',
          },
          ' To claim, send a GHS 100 processing fee by MoMo to 0244XXXXXX.',
        ],
      },
    ],
    basis: CSA,
    notes: PATTERN,
  },
  {
    id: 'shot-holdout-010',
    split: 'holdout',
    style: 'sms',
    sender: 'Data Bundle',
    category: 'message',
    expected: 'low',
    expectedFlags: [],
    bubbles: [
      {
        from: 'them',
        time: '08:00',
        parts: ['Your 5GB data bundle expires on 10-DEC-26. Dial *700# to renew.'],
      },
    ],
    basis: 'Normal telco bundle reminder, for false-positive testing.',
    notes: PATTERN,
  },
];

/** The message as plain text: bubbles joined by a newline, as the transcript would be. */
export const sampleText = (s: ScreenshotSample): string =>
  s.bubbles
    .map((b) => b.parts.map((p) => (typeof p === 'string' ? p : p.quote)).join(''))
    .join('\n');
