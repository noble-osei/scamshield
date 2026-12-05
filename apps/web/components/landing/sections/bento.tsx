import type { ReactNode } from 'react';
import {
  FileText,
  Image as ImageIcon,
  Link2,
  MessageSquareText,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { BENTO, type BentoKey } from './sections-content';
import { InvestmentDemo, JobDemo, LinkDemo, MessageDemo, ScreenshotDemo } from './demos';
import { SectionHeading } from './section-heading';

const ICON: Record<BentoKey, LucideIcon> = {
  messages: MessageSquareText,
  links: Link2,
  screenshots: ImageIcon,
  jobs: FileText,
  investments: TrendingUp,
};

const DEMO: Record<BentoKey, ReactNode> = {
  messages: <MessageDemo />,
  links: <LinkDemo />,
  screenshots: <ScreenshotDemo />,
  jobs: <JobDemo />,
  investments: <InvestmentDemo />,
};

/** Different tile sizes on purpose: not five identical cards. */
const SPAN: Record<BentoKey, string> = {
  messages: 'md:col-span-2 lg:col-span-4',
  links: 'lg:col-span-2 lg:row-span-2',
  screenshots: 'lg:col-span-2',
  jobs: 'lg:col-span-2',
  investments: 'md:col-span-2 lg:col-span-6 lg:grid lg:grid-cols-[1fr_auto] lg:items-end lg:gap-10',
};

export function Bento() {
  return (
    <section id="what-you-can-check" aria-labelledby="bento-title" className="py-12 md:py-20">
      <div className="mx-auto max-w-content px-(--gutter)">
        <SectionHeading
          id="bento-title"
          eyebrow="What you can check"
          className="mb-12"
          titleClassName="max-w-[16ch]"
        >
          Whatever landed in your inbox.
        </SectionHeading>
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-6">
          {BENTO.map((t) => {
            const Icon = ICON[t.key];
            return (
              <li key={t.key} className={`elevated flex flex-col rounded-card p-5 ${SPAN[t.key]}`}>
                <div>
                  <Icon
                    aria-hidden="true"
                    strokeWidth={1.5}
                    className="mb-4 size-5 text-text-muted"
                  />
                  <h3 className="text-h3 font-medium">{t.title}</h3>
                  <p className="mt-2 max-w-[48ch] text-body text-text-muted">{t.body}</p>
                </div>
                <div className="mt-6 lg:mt-auto lg:pt-6">{DEMO[t.key]}</div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
