import type { Metadata } from 'next';
import { ResultView } from '../../components/result/result-view';

export const metadata: Metadata = {
  title: 'Your result',
  robots: { index: false, follow: false },
};

export default function ResultPage() {
  return (
    <main className="mx-auto max-w-[720px] px-(--gutter) pb-24 pt-[calc(var(--nav-h)+48px)]">
      <ResultView />
    </main>
  );
}
