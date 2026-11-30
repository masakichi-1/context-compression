import { useEffect, useRef } from 'react';
import { FEEDBACK_EVENT, type Cue } from './feedback';
import css from './feedbackFx.module.css';

/** The screen answer to a cue where the device cannot vibrate: an edge flash over the picture (and a shake for a contact). */
export function FeedbackFx() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const cue = (e as CustomEvent<Cue>).detail;
      const el = ref.current;
      if (!el || cue === 'tap') return;
      el.dataset.cue = cue;
      el.classList.remove(css.go ?? "go");
      void el.offsetWidth;
      el.classList.add(css.go ?? "go");
    };
    window.addEventListener(FEEDBACK_EVENT, on);
    return () => window.removeEventListener(FEEDBACK_EVENT, on);
  }, []);
  return <div ref={ref} className={css.fx} aria-hidden="true" data-testid="feedback-fx" />;
}
