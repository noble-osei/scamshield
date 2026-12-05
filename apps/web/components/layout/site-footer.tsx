import { Logo } from '../brand/logo';
import { NAV_LINKS } from './nav-links';

const LEGAL_LINKS = [
  // Placeholder until the destinations exist.
  { label: 'Privacy', href: '#' },
  { label: 'Sources', href: '#' },
] as const;

const linkClass = 'text-small text-text-muted transition-colors duration-[180ms] hover:text-text';

export function SiteFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto grid max-w-content gap-12 px-(--gutter) py-16 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="flex flex-col gap-4">
          <Logo />
          <p className="max-w-[34ch] text-small text-text-muted">
            Paste a message, link or screenshot and see the red flags, with the evidence.
          </p>
        </div>

        <nav aria-label="Footer">
          <h2 className="mb-3 text-small font-medium uppercase tracking-[0.08em] text-text-muted">
            Product
          </h2>
          <ul className="flex flex-col gap-2">
            {NAV_LINKS.map((l) => (
              <li key={l.label}>
                <a href={l.href} className={linkClass}>
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Legal">
          <h2 className="mb-3 text-small font-medium uppercase tracking-[0.08em] text-text-muted">
            Trust
          </h2>
          <ul className="flex flex-col gap-2">
            {LEGAL_LINKS.map((l) => (
              <li key={l.label}>
                <a href={l.href} className={linkClass}>
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <label
            htmlFor="footer-region"
            className="mb-3 block text-small font-medium uppercase tracking-[0.08em] text-text-muted"
          >
            Region
          </label>
          {/* Placeholder: not wired to anything yet (region packs arrive in P2). */}
          <select
            id="footer-region"
            defaultValue="global"
            className="h-10 w-full rounded-control border border-border bg-surface-1 px-3 text-small text-text"
          >
            <option value="global">Global</option>
            <option value="gh">Ghana</option>
          </select>
        </div>
      </div>

      <div className="border-t border-border">
        <p className="mx-auto max-w-content px-(--gutter) py-6 text-small text-text-muted">
          Not a substitute for official advice; report to your local authorities. ScamShield can
          miss things, so use your own judgment too.
        </p>
      </div>
    </footer>
  );
}
