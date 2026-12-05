import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '../../ui/button';
import { FINAL_CTA } from './sections-content';

export function FinalCta() {
  return (
    <section aria-labelledby="final-title" className="py-16 md:py-24">
      <div className="mx-auto flex max-w-content flex-col items-start gap-8 px-(--gutter)">
        <h2 id="final-title" data-h2 className="max-w-[14ch] font-serif text-display">
          {FINAL_CTA.heading}
        </h2>
        <Button asChild size="lg">
          <Link href="/check">
            {FINAL_CTA.button}
            <ArrowRight aria-hidden="true" strokeWidth={1.5} />
          </Link>
        </Button>
      </div>
    </section>
  );
}
