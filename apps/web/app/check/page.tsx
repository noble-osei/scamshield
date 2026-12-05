import type { Metadata } from 'next';
import { CheckForm } from '../../components/check/check-form';
import { regionOptions } from '../../lib/check/regions';
import { regions } from '../../lib/engine/catalog';

export const metadata: Metadata = {
  title: 'Check a message or link',
  description:
    'Paste a message, email or link. ScamShield shows the warning signs it finds, quotes the words behind each one, and tells you what to do next.',
};

export default function CheckPage() {
  return (
    <main className="mx-auto max-w-[720px] px-(--gutter) pb-24 pt-[calc(var(--nav-h)+48px)]">
      <h1 className="font-serif text-h2">Check a message or link</h1>
      <p className="mb-8 mt-3 max-w-[52ch] text-body text-text-muted">
        Paste it below. ScamShield shows the warning signs it finds and what to do next.
      </p>
      <CheckForm regions={regionOptions(regions)} />
    </main>
  );
}
