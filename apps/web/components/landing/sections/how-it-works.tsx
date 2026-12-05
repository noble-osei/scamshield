import { HOW_CLOSING, HOW_STEPS, REGIONS } from './sections-content';
import { SectionHeading } from './section-heading';

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="py-12 md:py-20">
      <div className="mx-auto max-w-content px-(--gutter)">
        <SectionHeading
          id="how-title"
          eyebrow="How it works"
          className="mb-12"
          titleClassName="max-w-[22ch]"
        >
          Three checks, and none of them asks you to trust a score.
        </SectionHeading>

        <ol className="grid border-t border-border md:grid-cols-3 md:divide-x md:divide-border">
          {HOW_STEPS.map((s) => (
            <li
              key={s.n}
              className="border-b border-border py-8 md:border-b-0 md:px-8 md:first:pl-0 md:last:pr-0"
            >
              <p className="mb-6 font-mono text-code text-text-muted">{s.n}</p>
              <h3 className="text-h3 font-medium">{s.title}</h3>
              <p className="mt-3 text-body text-text-muted">{s.body}</p>
              {s.points ? (
                <ul className="mt-4 flex flex-col gap-2 text-body text-text">
                  {s.points.map((p) => (
                    <li key={p} className="flex gap-3">
                      <span
                        aria-hidden="true"
                        className="mt-[0.65em] h-px w-3 shrink-0 bg-text-muted"
                      />
                      {p}
                    </li>
                  ))}
                </ul>
              ) : null}
              {s.note ? <p className="mt-4 text-small text-text-muted">{s.note}</p> : null}
            </li>
          ))}
        </ol>

        <div className="mt-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <p className="max-w-[52ch] text-body text-text">{HOW_CLOSING}</p>
          <ul aria-label="Regions covered" className="flex gap-2">
            {REGIONS.map((r) => (
              <li
                key={r}
                className="inline-flex h-8 items-center rounded-full border border-border bg-surface-1 px-3 text-small font-medium text-text-muted"
              >
                {r}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
