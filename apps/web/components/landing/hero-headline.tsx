import styles from './hero.module.css';

type Word = { text: string; em?: boolean };

const WORDS: Word[] = [
  { text: 'Know' },
  { text: 'a' },
  { text: 'scam' },
  { text: 'before', em: true },
  { text: 'it' },
  { text: 'costs' },
  { text: 'you.' },
];

const HEADLINE = 'max-w-[15ch] origin-left font-serif text-display';

/**
 * "Know a scam *before* it costs you." One span per word, each with its stagger index.
 *
 * The exit on scroll (design.md §7.1: scale 0.96, blur to 8px, fade to 0.2) must not animate
 * `filter`, which repaints the text every frame. So a second, statically blurred copy sits on top
 * (aria-hidden, invisible until the exit starts) and the scroll timeline only animates transforms
 * and opacity: the sharp headline fades out while the blurred copy fades in to 0.2. The copy is
 * transparent text with a `text-shadow` (blur radius 16px = a Gaussian sigma of 8px, the same as
 * `filter: blur(8px)`), so the blur is painted once into the layer instead of being re-applied by
 * the compositor on every frame.
 */
export function HeroHeadline() {
  return (
    <div data-hero-exit className="relative origin-left">
      <h1 id="hero-title" data-hero-sharp className={HEADLINE}>
        {WORDS.map((w, i) => (
          <span key={i}>
            <span className={styles.word} style={{ ['--i' as string]: i }}>
              {w.em ? <em>{w.text}</em> : w.text}
            </span>
            {i < WORDS.length - 1 ? ' ' : null}
          </span>
        ))}
      </h1>
      <div
        aria-hidden="true"
        data-hero-blur
        className="pointer-events-none absolute inset-0 select-none opacity-0 will-change-[opacity]"
      >
        <p className={`${HEADLINE} text-transparent [text-shadow:0_0_16px_var(--text)]`}>
          {WORDS.map((w, i) => (
            <span key={i}>
              {w.em ? <em>{w.text}</em> : w.text}
              {i < WORDS.length - 1 ? ' ' : null}
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}
