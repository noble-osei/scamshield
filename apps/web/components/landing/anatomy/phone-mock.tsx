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
    <figure data-phone className="mx-auto w-full max-w-[320px]">
      <div className="rounded-[2.5rem] border border-border-strong bg-surface-1 p-3 shadow-(--inset-highlight)">
        <div className="overflow-hidden rounded-[2rem] border border-border bg-bg">
          <div className="flex items-center justify-between px-5 pt-3 text-small text-text-muted">
            <span>9:14</span>
            <span aria-hidden="true" className="h-5 w-20 rounded-full bg-surface-2" />
            <span aria-hidden="true" className="w-6" />
          </div>
          <div className="border-b border-border px-5 pb-3 pt-2 text-center">
            <p className="text-small font-medium text-text">ParcelGo</p>
            <p className="text-small text-text-muted">Text message</p>
          </div>
          <div className="min-h-[300px] px-4 py-5">
            <p className="mb-3 text-center text-small text-text-muted">Today 9:14</p>
            <div className="rounded-[1.1rem] rounded-tl-md bg-surface-2 px-4 py-3 font-mono text-code text-text">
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
        </div>
      </div>
      <figcaption className="mt-4 text-center text-small text-text-muted">
        Fictional example message
      </figcaption>
    </figure>
  );
}
