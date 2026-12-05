'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { clearHandoff, saveHandoff } from '../../lib/check/storage';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';

/**
 * The hero Check hands the typed text to /check through session storage (never the URL), and
 * /check starts the check at once. An empty box just opens /check. "Add screenshot" returns in P3.
 */
export function CheckerBox() {
  const router = useRouter();
  const [value, setValue] = useState('');

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (value.trim()) saveHandoff(value);
    else clearHandoff();
    router.push('/check');
  }

  return (
    <form onSubmit={onSubmit} className="elevated rounded-panel p-3">
      <label htmlFor="hero-check" className="sr-only">
        Message, link or email to check
      </label>
      <Textarea
        id="hero-check"
        rows={4}
        data-lenis-prevent
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Paste a message, link or email you're unsure about"
        className="min-h-28 resize-none border-0 bg-transparent shadow-none hover:border-transparent focus-visible:border-transparent"
      />
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-3">
        <Button type="submit" size="md">
          Check
          <ArrowRight aria-hidden="true" strokeWidth={1.5} />
        </Button>
      </div>
    </form>
  );
}
