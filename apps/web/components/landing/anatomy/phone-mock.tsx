import { BatteryFull, ChevronLeft, SendHorizontal, Signal, Wifi } from 'lucide-react';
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

export function PhoneMock() {
  return (
    <figure data-phone className={`${styles.phone} mx-auto`}>
      <div className={styles.device}>
        <span aria-hidden="true" className={`${styles.btn} ${styles.btnMute}`} />
        <span aria-hidden="true" className={`${styles.btn} ${styles.btnVolUp}`} />
        <span aria-hidden="true" className={`${styles.btn} ${styles.btnVolDown}`} />
        <span aria-hidden="true" className={`${styles.btn} ${styles.btnPower}`} />
        <div className={styles.screen}>
          <div
            className={`${styles.status} relative flex items-center justify-between px-6 pt-3 text-[12px] font-medium text-text`}
          >
            <span>9:14</span>
            <span aria-hidden="true" className={styles.camera} />
            <span aria-hidden="true" className="flex items-center gap-1 text-text">
              <Signal className="size-3.5" strokeWidth={1.5} />
              <Wifi className="size-3.5" strokeWidth={1.5} />
              <BatteryFull className="size-4" strokeWidth={1.5} />
            </span>
          </div>
          <div
            className={`${styles.head} flex items-center gap-2 border-b border-border px-3 pb-3 pt-4`}
          >
            <ChevronLeft aria-hidden="true" className="size-5 text-text-muted" strokeWidth={1.5} />
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-small font-medium text-text"
            >
              P
            </span>
            <div className="min-w-0 leading-tight whitespace-nowrap">
              <p className="text-small font-medium text-text">ParcelGo</p>
              <p className="text-[12px] text-text-muted">Text message</p>
            </div>
          </div>
          <div className={`${styles.thread} flex-1 overflow-hidden px-3 pt-4`}>
            <p className="mb-3 text-center text-[12px] text-text-muted">Today 9:14</p>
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
            <p className={`${styles.delivered} mt-1.5 pl-2 text-[11px] text-text-muted`}>
              Delivered 9:14
            </p>
          </div>
          <div
            className={`${styles.input} flex items-center gap-2 border-t border-border px-3 pb-5 pt-3`}
          >
            <span
              className={`${styles.field} flex-1 whitespace-nowrap rounded-full border border-border bg-surface-1 px-4 py-2 text-small text-text-muted`}
            >
              Text message
            </span>
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-full bg-surface-2 text-text-muted"
            >
              <SendHorizontal className="size-4" strokeWidth={1.5} />
            </span>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-center text-small text-text-muted">
        Fictional example message
      </figcaption>
    </figure>
  );
}
