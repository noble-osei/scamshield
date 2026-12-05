import type { LinkInfo, ReportTo } from '@scamshield/core';
import { COPY } from './copy';

type Channel = ReportTo['channels'][number];

export type ChannelAction = { href: string; label: string; external: boolean };

/** Tappable action for a report channel (AC-11). */
export function channelAction(ch: Channel): ChannelAction {
  switch (ch.type) {
    case 'phone':
      return { href: `tel:${ch.value}`, label: `Call ${ch.value}`, external: false };
    case 'ussd':
      return {
        href: `tel:${ch.value.replaceAll('#', '%23')}`,
        label: `Dial ${ch.value}`,
        external: false,
      };
    case 'sms':
      return { href: `sms:${ch.value}`, label: `Text ${ch.value}`, external: false };
    case 'whatsapp':
      return {
        href: `https://wa.me/${ch.value.replace(/\D/g, '')}`,
        label: `WhatsApp ${ch.value}`,
        external: true,
      };
    case 'email':
      return { href: `mailto:${ch.value}`, label: `Email ${ch.value}`, external: false };
    case 'web':
      return { href: ch.value, label: hostOf(ch.value) ?? 'Open website', external: true };
  }
}

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** "Reported by <host>" for news style sources; null for official ones (AC-11). */
export function reportedBy(entry: Pick<ReportTo, 'sourceType' | 'sourceUrl'>): string | null {
  if (entry.sourceType === 'official') return null;
  const host = hostOf(entry.sourceUrl);
  return host ? `Reported by ${host}` : null;
}

/** Domain age line for a link card; unknown age is never presented as a warning sign (AC-10). */
export function domainAgeText(link: Pick<LinkInfo, 'domain' | 'domainAgeDays'>): string {
  if (link.domainAgeDays !== undefined) {
    const d = link.domainAgeDays;
    return `Domain age: ${d} ${d === 1 ? 'day' : 'days'}`;
  }
  return link.domain.toLowerCase().endsWith('.gh') ? COPY.ghDomainAge : COPY.domainAge;
}
