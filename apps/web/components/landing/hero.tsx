import { CheckerBox } from './checker-box';
import { HeroHeadline } from './hero-headline';
import styles from './hero.module.css';
import { ShieldHero } from './shield/shield-hero';

const rise = (delay: number) => ({ ['--delay' as string]: `${delay}ms` });

export function Hero() {
  return (
    <section
      data-hero
      aria-labelledby="hero-title"
      className="hero-glow relative overflow-hidden pt-[calc(var(--nav-h)+48px)] pb-24 md:pt-[calc(var(--nav-h)+96px)] md:pb-12"
    >
      <div className="relative mx-auto grid max-w-content items-center gap-12 px-(--gutter) lg:grid-cols-[1.15fr_0.85fr]">
        {/* One shield instance: a faint backdrop behind the text below lg, the right column on lg. */}
        <div className="pointer-events-none absolute -top-8 -right-16 w-52 opacity-35 sm:w-72 lg:static lg:order-2 lg:w-auto lg:opacity-100">
          <ShieldHero />
        </div>

        <div className="relative">
          <p
            className={`${styles.rise} mb-6 text-small font-medium uppercase tracking-[0.08em] text-text-muted`}
            style={rise(0)}
          >
            AI scam checker · free
          </p>
          <HeroHeadline />
          {/* Static on purpose: this paragraph must paint with the HTML (LCP). */}
          <p className="mt-6 max-w-[52ch] text-body text-text-muted">
            Paste a message, link or screenshot. ScamShield shows you the red flags, explains them,
            and tells you what to do next.
          </p>
          <div className={`${styles.rise} mt-10 max-w-[620px]`} style={rise(450)}>
            <CheckerBox />
            <p className="mt-4 text-small text-text-muted">
              No sign-up · We don&apos;t keep your screenshots
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
