import Link from 'next/link';
import { ArrowRight, ImagePlus } from 'lucide-react';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';

/**
 * Visual only (P1). Both actions just open /check; the typed text is never sent
 * anywhere, and never put in a URL. Hand-off arrives with the check flow (P2).
 */
export function CheckerBox() {
  return (
    <div className="elevated rounded-panel p-3">
      <label htmlFor="hero-check" className="sr-only">
        Message, link or email to check
      </label>
      <Textarea
        id="hero-check"
        rows={4}
        data-lenis-prevent
        placeholder="Paste a message, link or email you're unsure about"
        className="min-h-28 resize-none border-0 bg-transparent shadow-none hover:border-transparent focus-visible:border-transparent"
      />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <Button asChild variant="secondary" size="md">
          <Link href="/check">
            <ImagePlus aria-hidden="true" strokeWidth={1.5} />
            Add screenshot
          </Link>
        </Button>
        <Button asChild size="md">
          <Link href="/check">
            Check
            <ArrowRight aria-hidden="true" strokeWidth={1.5} />
          </Link>
        </Button>
      </div>
    </div>
  );
}
