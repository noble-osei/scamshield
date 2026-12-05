import type { ReactNode } from 'react';
import { MESSAGE } from './anatomy-content';
import styles from './anatomy.module.css';

/** Pure CSS/HTML phone. The message is split into word spans so the story can type it in. */
function Words({ text }: { text: string }) {
  const words = text.split(/(\s+)/);
  return (
    <>
      {words.map((w, i) =>
        /^\s+$/.test(w) || w === '' ? (
          w
        ) : (
          <span key={i} data-w>
            {w}
          </span>
        ),
      )}
    </>
  );
}

function Mark({ k, children }: { k: 'time' | 'fee' | 'link'; children: ReactNode }) {
  return (
    <mark
      data-mark={k}
      className={`${styles.mark} ${k === 'link' ? styles.red : styles.amber} bg-transparent`}
    >
      {children}
    </mark>
  );
}

/** Status bar glyphs, drawn inline so they stay sharp and inherit the text colour. */
function StatusIcons() {
  return (
    <span aria-hidden="true" className={styles.statusIcons}>
      <svg viewBox="0 0 18 12">
        <rect x="0" y="8" width="3" height="4" rx="0.8" />
        <rect x="5" y="5.5" width="3" height="6.5" rx="0.8" />
        <rect x="10" y="3" width="3" height="9" rx="0.8" />
        <rect x="15" y="0" width="3" height="12" rx="0.8" />
      </svg>
      <svg viewBox="0 0 17 12">
        <path d="M8.5 2.2c2.3 0 4.4.9 6 2.4l1.1-1.2A10.5 10.5 0 0 0 8.5.5C5.7.5 3.1 1.6 1.4 3.4l1.1 1.2a8.8 8.8 0 0 1 6-2.4Zm0 3.4c1.4 0 2.7.5 3.7 1.5l1.1-1.2a7 7 0 0 0-9.6 0l1.1 1.2c1-1 2.3-1.5 3.7-1.5Zm0 3.3c.6 0 1.2.2 1.6.7L8.5 11.3 6.9 9.6c.4-.5 1-.7 1.6-.7Z" />
      </svg>
      <svg viewBox="0 0 27 12">
        <rect
          x="0.5"
          y="0.5"
          width="23"
          height="11"
          rx="3.2"
          fill="none"
          stroke="currentColor"
          opacity="0.45"
        />
        <rect x="2" y="2" width="20" height="8" rx="2" />
        <path d="M25 4v4c.8-.3 1.5-1.1 1.5-2S25.8 4.3 25 4Z" opacity="0.5" />
      </svg>
    </span>
  );
}

export function PhoneMock() {
  return (
    <figure data-phone className={`${styles.phone} mx-auto`}>
      <div className={styles.device}>
        <span aria-hidden="true" className={`${styles.btn} ${styles.btnMute}`} />
        <span aria-hidden="true" className={`${styles.btn} ${styles.btnVolUp}`} />
        <span aria-hidden="true" className={`${styles.btn} ${styles.btnVolDown}`} />
        <span aria-hidden="true" className={`${styles.btn} ${styles.btnPower}`} />
        <div className={styles.screen}>
          <span aria-hidden="true" className={styles.island} />
          <div className={styles.status}>
            <span>9:14</span>
            <StatusIcons />
          </div>
          <div className={styles.head}>
            <span aria-hidden="true" className={styles.back}>
              <svg
                viewBox="0 0 12 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M10 2 2 10l8 8" />
              </svg>
            </span>
            <div className={styles.who}>
              <span aria-hidden="true" className={styles.avatar}>
                P
              </span>
              <p className={styles.name}>
                ParcelGo
                <svg
                  aria-hidden="true"
                  viewBox="0 0 8 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m2 1.5 4.5 4.5L2 10.5" />
                </svg>
              </p>
              <p className={styles.caption}>Text Message</p>
            </div>
            <span aria-hidden="true" />
          </div>
          <div className={styles.thread}>
            <p className={styles.stamp}>
              <b>Today</b> 9:14
            </p>
            <div data-bubble className={styles.bubble}>
              {MESSAGE.map((seg, i) =>
                seg.mark ? (
                  <Mark key={i} k={seg.mark}>
                    <Words text={seg.text} />
                  </Mark>
                ) : (
                  <Words key={i} text={seg.text} />
                ),
              )}
            </div>
          </div>
          <div className={styles.input}>
            <span aria-hidden="true" className={styles.plus}>
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <path d="M8 2v12M2 8h12" />
              </svg>
            </span>
            <span className={styles.field}>
              Text message
              <svg
                aria-hidden="true"
                viewBox="0 0 14 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              >
                <rect x="4.5" y="1" width="5" height="9" rx="2.5" />
                <path d="M1.5 8.5a5.5 5.5 0 0 0 11 0M7 14v3" />
              </svg>
            </span>
          </div>
          <span aria-hidden="true" className={styles.home} />
        </div>
      </div>
      <figcaption className="mt-4 text-center text-small text-text-muted">
        Fictional example message
      </figcaption>
    </figure>
  );
}
