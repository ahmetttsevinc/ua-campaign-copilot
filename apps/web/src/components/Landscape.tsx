import { useEffect, useRef, useState } from 'react';
import { DatabaseIcon, GlobeIcon, ShieldIcon } from './icons';

const sources = [
  {
    label: 'Campaigns',
    name: 'Internal database',
    Icon: DatabaseIcon,
    detail: 'Compare daily spend, clicks, installs and revenue to find which campaigns changed.',
  },
  {
    label: 'Attribution',
    name: 'Attribution provider',
    Icon: GlobeIcon,
    detail: 'Match campaign IDs to attributed installs, day 1 and day 7 retention, and purchases to check user quality.',
  },
  {
    label: 'Fraud signals',
    name: 'Fraud vendor',
    Icon: ShieldIcon,
    detail: 'Check suspicious install rates, click-to-install times and flagged sub-publishers for signs of fraud.',
  },
];

export function Landscape({ step }: { step?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const [hovered, setHovered] = useState(-1);
  const open = hovered < 0 ? active : hovered;
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let dispose: (() => void) | undefined;
    let stopped = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || motion.matches || dispose) return;
        observer.unobserve(el);
        import('../terrain')
          .then(({ mount }) => {
            if (!stopped) dispose = mount(el, motion);
          })
          .catch(() => {
            /* The poster and HTML remain interactive. */
          });
      },
      { rootMargin: '100px' },
    );
    const watch = () => observer.observe(el);
    watch();
    motion.addEventListener('change', watch);
    return () => {
      stopped = true;
      motion.removeEventListener('change', watch);
      observer.disconnect();
      dispose?.();
    };
  }, []);
  return (
    <div
      ref={host}
      className="landscape"
      data-active={step ?? open}
      onPointerLeave={() => setHovered(-1)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setActive(-1);
          setHovered(-1);
        }
      }}
      onBlur={() => setActive(-1)}
    >
      <img src="/terrain.webp" alt="" />
      {step === undefined &&
        sources.map(({ label, Icon, name, detail }, i) => (
          <button
            key={label}
            className="pin"
            aria-expanded={open === i}
            aria-label={label}
            onPointerLeave={() => setHovered(-1)}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') setHovered(i);
            }}
            onClick={() => {
              setHovered(-1);
              setActive(active === i ? -1 : i);
            }}
          >
            <Icon size={15} />
            {label}
            {open === i && (
              <span>
                <b>{name}</b>
                {detail}
              </span>
            )}
          </button>
        ))}
    </div>
  );
}

export function SourceGuide() {
  const [step, setStep] = useState(0);
  const guide = useRef<HTMLElement>(null);
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      if (!guide.current) return;
      const bounds = guide.current.getBoundingClientRect();
      if (bounds.bottom < 0 || bounds.top > innerHeight || motion.matches) return;
      setStep(Math.max(0, Math.min(2, Math.floor(((Math.min(450, innerHeight * 0.5) - bounds.top) * 3) / bounds.height))));
    };
    update();
    window.addEventListener('scroll', update);
    return () => window.removeEventListener('scroll', update);
  }, []);
  return (
    <section id="sources" className="wrap" aria-labelledby="source-heading" tabIndex={-1}>
      <div>
        <div className="eyebrow">
          <i /> Data sources
        </div>
        <h2 id="source-heading">How Copilot builds an answer</h2>
        <p>Copilot joins the sources your question needs. Follow each step and trace every number back to its source.</p>
        <article ref={guide}>
          {sources.map(({ name, detail, Icon }, i) => (
            <button key={name} aria-pressed={step === i} onClick={() => setStep(i)}>
              <Icon size={20} />
              <strong>{name}</strong>
              <span>{detail}</span>
            </button>
          ))}
        </article>
      </div>
      <figure data-step={step}>
        <Landscape step={step} />
        <figcaption>Illustration · {sources[step]?.label}</figcaption>
      </figure>
    </section>
  );
}
