// TypeScript 6 does not auto-include @types/*; this test reads the shipped data with node:fs.
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadCoreCatalog, loadRegionPack } from '../catalog/loaders';
import { extract } from '../extract';
import type { LinkInfo } from '../schemas/assessment';
import { matchRules } from './match';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (rel: string): unknown => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const core = loadCoreCatalog(read('data/indicators/core.json'));
const gh = loadRegionPack(read('data/regions/gh.json'));
if (!core.ok || !gh.ok) throw new Error('shipped data does not validate');
const catalog = core.data;
const region = gh.data;
const brands = [...catalog.brands, ...region.brands];

const link = (over: Partial<LinkInfo> = {}): LinkInfo => ({
  input: 'https://example.test/x',
  hops: 0,
  domain: 'example.test',
  shortener: false,
  safeBrowsing: 'not-flagged',
  ...over,
});

interface Case {
  /** Text that must trigger the indicator. */
  positive: { text: string; links?: LinkInfo[] };
  /** Input that must NOT trigger it. */
  negative: { text: string; links?: LinkInfo[] };
}
/** Indicators with no keywords or features: only the AI can raise them. */
const AI_ONLY: Record<string, string> = {
  'unverifiable-entity': 'No address, registration or licence number was given for this job.',
  'gh-faceless-entity': 'The platform has no address, licence or contact person. Invest now.',
};

const CASES: Record<string, Case> = {
  'credential-request': {
    positive: { text: 'Please reply with the 6-digit code we sent you.' },
    negative: { text: 'Your bus leaves at noon. See you at the station.' },
  },
  'remote-access-request': {
    positive: { text: 'Please install AnyDesk so we can help you.' },
    negative: { text: 'Download the app from the official store.' },
  },
  'safe-browsing-flagged': {
    positive: { text: 'Click here', links: [link({ safeBrowsing: 'flagged' })] },
    negative: {
      text: 'Click here',
      links: [link({ safeBrowsing: 'not-flagged' }), link({ safeBrowsing: 'unavailable' })],
    },
  },
  'lookalike-domain': {
    positive: { text: 'Log in', links: [link({ lookalikeOf: 'PayPal' })] },
    negative: { text: 'Log in', links: [link()] },
  },
  'new-domain': {
    positive: { text: 'Log in', links: [link({ domainAgeDays: 5 })] },
    negative: { text: 'Log in', links: [link({ domainAgeDays: 400 }), link()] },
  },
  'link-shortener': {
    positive: {
      text: 'Open it',
      links: [link({ shortener: true, hops: 1, finalUrl: 'https://x.test/' })],
    },
    negative: { text: 'Open it', links: [link({ shortener: false })] },
  },
  'upfront-fee-job': {
    positive: { text: 'Pay the registration fee to start your job.' },
    negative: { text: 'Your order has shipped.' },
  },
  'guaranteed-high-returns': {
    positive: { text: 'Guaranteed 20% weekly profit, risk-free.' },
    negative: { text: 'Our newsletter is out today.' },
  },
  'recruitment-earnings': {
    positive: { text: 'Earn a referral bonus when you invite friends.' },
    negative: { text: 'Thanks for your order.' },
  },
  'task-based-earning': {
    positive: { text: 'Complete daily tasks and recharge to unlock VIP level 2.' },
    negative: { text: 'See you at lunch.' },
  },
  'unusual-payment-method': {
    positive: { text: 'Pay with a gift card or bitcoin.' },
    negative: { text: 'Shall we have lunch at one?' },
  },
  'authority-impersonation': {
    positive: { text: 'This is the customer care team of your bank.' },
    negative: { text: 'See you at lunch.' },
  },
  'account-threat': {
    positive: { text: 'Your account will be suspended. Verify your account.' },
    negative: { text: 'Welcome to the team.' },
  },
  'prize-or-refund-bait': {
    positive: { text: 'Congratulations, you have won a lottery prize.' },
    negative: { text: 'The meeting is at three.' },
  },
  'wrong-transfer-reversal': {
    positive: { text: 'I sent money by mistake, please send it back.' },
    negative: { text: 'Where are you now?' },
  },
  'blackmail-threat': {
    positive: { text: 'Pay or we leak your video of you.' },
    negative: { text: 'Happy birthday!' },
  },
  'urgency-pressure': {
    positive: { text: 'Urgent: reply within 2 hours.' },
    negative: { text: 'No rush, answer whenever you can.' },
  },
  'secrecy-request': {
    positive: { text: "Please don't tell anyone and keep this confidential." },
    negative: { text: 'Tell everyone the good news!' },
  },
  'move-to-private-chat': {
    positive: { text: 'WhatsApp me for the details.' },
    negative: { text: 'Call me at noon.' },
  },
  'personal-documents-request': {
    positive: { text: 'Send a scan of your passport and national ID.' },
    negative: { text: 'Bring a pen to the exam.' },
  },
  'too-good-to-be-true-offer': {
    positive: { text: 'Work from home, no experience needed.' },
    negative: { text: 'See you tomorrow.' },
  },
  'unsolicited-offer': {
    positive: { text: 'You have been selected for this role.' },
    negative: { text: 'Meet at nine.' },
  },
  'free-email-for-company': {
    positive: { text: 'Email our recruiter at jobs@gmail.com.' },
    negative: { text: 'Email me at jobs@acme-corp.com.' },
  },
  'generic-greeting': {
    positive: { text: 'Dear customer, your statement is ready.' },
    negative: { text: 'Dear Esi, your statement is ready.' },
  },
  'gh-momo-pin-request': {
    positive: { text: 'Send your MoMo PIN to approve the prompt.' },
    negative: { text: 'Open the app and check your balance.' },
  },
  'gh-momo-fake-reversal': {
    positive: { text: 'Sent to your momo by mistake. Please reverse the money.' },
    negative: { text: 'Lunch at one?' },
  },
  'gh-momo-fake-block-or-promo': {
    positive: { text: 'Your wallet blocked. Claim the MTN promotion now.' },
    negative: { text: 'Your parcel is on its way.' },
  },
  'gh-security-recruitment-fee': {
    positive: { text: 'Police service recruitment is open. Pay a processing fee.' },
    negative: { text: 'Bring your lunch to the picnic.' },
  },
  'gh-foreign-subsidiary-investment': {
    positive: { text: 'We are a subsidiary of a global firm. Lease a mining machine.' },
    negative: { text: 'The picnic is on Saturday.' },
  },
  'gh-public-figure-endorsement': {
    positive: { text: 'This fund is endorsed by the president.' },
    negative: { text: 'The fund report is attached.' },
  },
  'gh-whatsapp-code': {
    positive: { text: 'I sent you a code by mistake, please send the whatsapp code.' },
    negative: { text: 'Join the class group chat on Monday.' },
  },
  'gh-fake-business-listing': {
    positive: { text: 'Pay to this number to secure the booking deposit.' },
    negative: { text: 'The hotel is near the station.' },
  },
};

const allIds = [...catalog.indicators.map((i) => i.id), ...region.indicators.map((i) => i.id)];

function run(text: string, links?: LinkInfo[]) {
  const features = extract(text, { brands });
  return matchRules({ text, inputType: 'text', links }, features, catalog, region);
}

describe('every shipped indicator is covered', () => {
  it('has a table entry (or an AI-only note) for each indicator and nothing stale', () => {
    expect([...Object.keys(CASES), ...Object.keys(AI_ONLY)].sort()).toEqual([...allIds].sort());
  });
});

describe.each(Object.entries(CASES))('%s', (id, c) => {
  it('hits on a positive input, with evidence that points into the original text', () => {
    const hit = run(c.positive.text, c.positive.links).find((h) => h.indicatorId === id);
    expect(hit, `${id} should hit`).toBeDefined();
    expect(hit?.evidence.length).toBeGreaterThan(0);
    for (const e of hit?.evidence ?? []) {
      if (e.kind === 'text') expect(c.positive.text.slice(e.start, e.end)).toBe(e.quote);
    }
  });

  it('does not hit on a negative input', () => {
    const hits = run(c.negative.text, c.negative.links);
    expect(hits.map((h) => h.indicatorId)).not.toContain(id);
  });
});

describe.each(Object.entries(AI_ONLY))('%s (AI-only)', (id, text) => {
  it('has no rule signals, so rules never raise it (even on a matching description)', () => {
    const ind = [...catalog.indicators, ...region.indicators].find((i) => i.id === id);
    expect(ind?.signals).toEqual({ keywords: [], features: [] });
    expect(run(text).map((h) => h.indicatorId)).not.toContain(id);
  });
});
