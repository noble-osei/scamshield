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

/** "Know a scam *before* it costs you." One span per word, each with its stagger index. */
export function HeroHeadline() {
  return (
    <h1 id="hero-title" data-hero-exit className="max-w-[15ch] origin-left font-serif text-display">
      {WORDS.map((w, i) => (
        <span key={i}>
          <span className={styles.word} style={{ ['--i' as string]: i }}>
            {w.em ? <em>{w.text}</em> : w.text}
          </span>
          {i < WORDS.length - 1 ? ' ' : null}
        </span>
      ))}
    </h1>
  );
}
