import type { Metadata } from 'next';
import { buildVerifyData, type VerifyByRegion } from '../../lib/check/claims';
import { regions } from '../../lib/engine/catalog';
import { ResultView } from '../../components/result/result-view';

export const metadata: Metadata = {
  title: 'Your result',
  robots: { index: false, follow: false },
};

const verifyByRegion: VerifyByRegion = Object.fromEntries(
  [...regions.values()].map((pack) => [pack.code, buildVerifyData(pack)]),
);

export default function ResultPage() {
  return (
    <main className="mx-auto max-w-[720px] px-(--gutter) pb-24 pt-[calc(var(--nav-h)+48px)]">
      <ResultView verifyByRegion={verifyByRegion} />
    </main>
  );
}
