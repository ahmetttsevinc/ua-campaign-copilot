import type { CampaignPulse } from '@copilot/shared';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { changeSentiment, formatChange } from '../lib/format';
import { isMaterial, layoutPeaks, type Peak, peakAt, roasScale, summitTop } from '../lib/landscape';
import type { Terrain } from '../terrain';

type Week = 'before' | 'after';

interface Props {
  pulse: CampaignPulse | undefined;
  /** Campaigns to pin. Defaults to every campaign with a material change. */
  pinned?: string[];
  /** Makes peaks clickable; without it the landscape is a picture with labels. */
  onPick?: (peak: Peak) => void;
  /** Adds the week switch and opens on the week before, so the change plays out once. */
  replay?: boolean;
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const roas = (v: number | null) => (v === null ? 'no spend' : v.toFixed(2));
const percent = (v: number) => `${(v * 100).toFixed(2)}%`;
const change = (p: Peak) => (p.paused ? 'Paused' : formatChange(p.changePct));

export function Landscape({ pulse, pinned, onPick, replay = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const terrain = useRef<Terrain | null>(null);
  const [week, setWeek] = useState<Week>(replay ? 'before' : 'after');
  const [hovered, setHovered] = useState<Peak | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const peaks = useMemo(() => (pulse ? layoutPeaks(pulse) : []), [pulse]);
  const scale = useMemo(() => roasScale(peaks), [peaks]);
  const pins = peaks.filter((p) => (pinned ? pinned.includes(p.id) : isMaterial(p) && !p.paused));
  const lit = hovered?.id ?? focused;

  const state = useRef({ week: week === 'after' ? 1 : 0, lit });
  useEffect(() => {
    state.current = { week: week === 'after' ? 1 : 0, lit };
    terrain.current?.set(state.current);
  }, [week, lit]);

  useEffect(() => {
    const el = host.current;
    if (!el || peaks.length === 0) return;
    let stopped = false;
    let play: ReturnType<typeof setTimeout> | undefined;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    // The 3D code is large and decorative to load, so it never holds up the question box.
    import('../terrain')
      .then(({ mount }) => {
        if (stopped) return;
        terrain.current = mount(el, peaks, state.current, motion);
      })
      .catch(() => {
        /* The poster, the pins and the week switch keep working. */
      })
      .finally(() => {
        if (!stopped) play = setTimeout(() => setWeek('after'), motion.matches ? 0 : 900);
      });
    return () => {
      stopped = true;
      clearTimeout(play);
      terrain.current?.dispose();
      terrain.current = null;
    };
  }, [peaks]);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = host.current?.getBoundingClientRect();
    return r ? peakAt(peaks, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, week, scale) : null;
  };
  const tip = hovered && !pins.includes(hovered) ? hovered : null;

  return (
    <div
      ref={host}
      className="landscape"
      data-testid="landscape"
      data-week={week}
      data-pickable={(onPick && hovered) || undefined}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse') setHovered(at(e));
      }}
      onPointerLeave={() => setHovered(null)}
      onClick={(e) => {
        const peak = at(e);
        if (peak) onPick?.(peak);
      }}
    >
      <img src="/terrain.webp" alt="" />
      {pins.map((p) => {
        const from = summitTop(p, Math.max(p.before ?? 0, p.after ?? 0), scale);
        const Tag = onPick ? 'button' : 'span';
        return (
          <Tag
            key={p.id}
            className="pin"
            data-testid="landscape-pin"
            data-campaign={p.id}
            data-sentiment={changeSentiment('roas', p.changePct)}
            style={{ left: percent(p.x), top: percent(from), '--drop': summitTop(p, p[week], scale) - from } as CSSProperties}
            {...(onPick
              ? {
                  type: 'button' as const,
                  'aria-label': `Ask about ${p.name}: ROAS ${roas(p.before)} to ${roas(p.after)}, ${change(p)}`,
                  onFocus: () => setFocused(p.id),
                  onBlur: () => setFocused(null),
                  onClick: (e: React.MouseEvent) => {
                    e.stopPropagation();
                    onPick(p);
                  },
                }
              : {})}
          >
            {p.label}
            <b>{change(p)}</b>
          </Tag>
        );
      })}
      {tip && (
        <span className="peak-tip" style={{ left: percent(tip.x), top: percent(summitTop(tip, tip[week], scale)) }} aria-hidden>
          <strong>{tip.label}</strong> ROAS {roas(tip.before)} to {roas(tip.after)}, {change(tip)}
        </span>
      )}
      {replay && pulse && (
        <div className="weeks" role="group" aria-label="Week shown" onClick={(e) => e.stopPropagation()}>
          {(['before', 'after'] as const).map((w) => (
            <button key={w} type="button" aria-pressed={week === w} onClick={() => setWeek(w)} data-testid={`week-${w}`}>
              {day(pulse[w].from)} to {day(pulse[w].to)}
            </button>
          ))}
          <p>Each peak is a campaign. Height is ROAS.</p>
        </div>
      )}
    </div>
  );
}
