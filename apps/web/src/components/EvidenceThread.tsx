import { useEffect, useState } from 'react';
import { useEvidence } from '../lib/evidence';

/**
 * While an evidence link is hovered or focused, draws a line from it to the step it cites.
 * Decorative: the step is highlighted and the link is labelled without it.
 */
export function EvidenceThread() {
  const { highlighted } = useEvidence();
  const [path, setPath] = useState<string | null>(null);

  useEffect(() => {
    if (highlighted === null) {
      setPath(null);
      return;
    }
    const measure = () => {
      const links = [...document.querySelectorAll<HTMLElement>(`[data-testid="evidence-link"][data-step="${highlighted}"]`)];
      const link = links.find((l) => l.matches(':hover, :focus'));
      const step = document.querySelector<HTMLElement>(`[data-testid="trace-step"][data-step-number="${highlighted}"]`);
      const list = step?.closest('[data-trace-scroll]');
      if (!link || !step || !list) return setPath(null);
      const from = link.getBoundingClientRect();
      const to = step.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      const y2 = to.top + 20;
      // Only where the trace sits beside the answer, and the step is not scrolled out of view.
      if (to.left <= from.right || y2 < box.top || y2 > box.bottom) return setPath(null);
      const y1 = from.top + from.height / 2;
      const bend = (to.left - from.right) / 2;
      setPath(`M${from.right} ${y1} C${from.right + bend} ${y1} ${to.left - bend} ${y2} ${to.left} ${y2}`);
    };
    measure();
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [highlighted]);

  if (!path) return null;
  return (
    <svg className="evidence-thread" aria-hidden data-testid="evidence-thread">
      <path d={path} pathLength={1} />
    </svg>
  );
}
