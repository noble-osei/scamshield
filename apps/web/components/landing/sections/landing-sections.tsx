import { Bento } from './bento';
import { FinalCta } from './final-cta';
import { Honest } from './honest';
import { HowItWorks } from './how-it-works';
import { Privacy } from './privacy';
import styles from './sections.module.css';

/** Sections 4-8 of design.md §8, below the Anatomy story. */
export function LandingSections() {
  return (
    <div data-sections className={styles.root}>
      <Bento />
      <HowItWorks />
      <Honest />
      <Privacy />
      <FinalCta />
    </div>
  );
}
