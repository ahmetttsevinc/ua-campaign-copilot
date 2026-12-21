import type { CampaignPulse } from '@copilot/shared';

/**
 * The landscape is a chart: one peak per campaign, height proportional to ROAS from a zero
 * baseline. Position carries no meaning; big movers simply get the slots nobody stands in front of.
 */
export interface Peak {
  id: string;
  name: string;
  /** Short label for a pin, e.g. "Tile Tide US". */
  label: string;
  paused: boolean;
  before: number | null;
  after: number | null;
  changePct: number | null;
  /** Horizontal position, 0..1. */
  x: number;
  /** 0 = back, 2 = front. */
  ridge: number;
  /** Narrowness of the peak; bigger budgets make broader mountains. */
  slope: number;
}

/** A change this large is worth a pin. The agent's prompt treats about 15% as material too. */
const MATERIAL_PCT = 15;
export const RIDGE_HEIGHT = [0.52, 0.46, 0.42] as const;

const SLOTS: { x: number; ridge: number }[] = [
  // Reserved for the biggest movers, clear of each other and of the headline.
  { x: 0.49, ridge: 2 },
  { x: 0.77, ridge: 2 },
  { x: 0.63, ridge: 1 },
  ...[0.4, 0.5, 0.57, 0.66, 0.72, 0.8, 0.87, 0.95].map((x) => ({ x, ridge: 0 })),
  ...[0.27, 0.35, 0.42, 0.55, 0.74, 0.85, 0.96].map((x) => ({ x, ridge: 1 })),
  ...[0.23, 0.31, 0.38, 0.63, 0.9, 0.98].map((x) => ({ x, ridge: 2 })),
];
const RESERVED = 3;

export const isMaterial = (p: { changePct: number | null }) => p.changePct !== null && Math.abs(p.changePct) >= MATERIAL_PCT;

export function shortName(name: string): string {
  const [app, country] = name.split(' | ');
  return country ? `${app} ${country}` : name;
}

export function layoutPeaks(pulse: CampaignPulse): Peak[] {
  const byMove = [...pulse.campaigns].sort((a, b) => Math.abs(b.roasChangePct ?? 0) - Math.abs(a.roasChangePct ?? 0) || a.id.localeCompare(b.id));
  const movers = byMove.slice(0, RESERVED);
  const rest = pulse.campaigns.filter((c) => !movers.includes(c)).sort((a, b) => a.id.localeCompare(b.id));
  const maxSpend = Math.max(...pulse.campaigns.map((c) => c.spendUsd), 1);
  return [...movers, ...rest].flatMap((c, i) => {
    const slot = SLOTS[i];
    if (!slot) return [];
    return [
      {
        id: c.id,
        name: c.name,
        label: shortName(c.name),
        paused: c.status === 'paused',
        before: c.roasBefore,
        after: c.roasAfter,
        changePct: c.roasChangePct,
        slope: 24 - 13 * Math.sqrt(c.spendUsd / maxSpend),
        ...slot,
      },
    ];
  });
}

/** Tallest ROAS in either week; both weeks share one scale, otherwise a drop would not look like one. */
export const roasScale = (peaks: Peak[]) => Math.max(...peaks.flatMap((p) => [p.before ?? 0, p.after ?? 0]), 0.01);

// Mirrors the vertex shader in terrain.ts, so HTML pins sit exactly on the summits.
const SUMMIT_Z = 0.31;
export function summitTop(peak: Peak, roas: number | null, scale: number): number {
  const height = ((roas ?? 0) / scale) * (RIDGE_HEIGHT[peak.ridge] ?? 0);
  return 1 - (0.38 - peak.ridge * 0.1 - 0.32 * (SUMMIT_Z - 0.05) + height);
}

/** The peak under the pointer (0..1 coordinates), front ridges first. */
export function peakAt(peaks: Peak[], x: number, y: number, week: 'before' | 'after', scale: number): Peak | null {
  const hits = peaks.filter((p) => Math.abs(p.x - x) < 0.04 && y > summitTop(p, p[week], scale) - 0.03 && y < summitTop(p, 0, scale) + 0.05);
  return hits.sort((a, b) => b.ridge - a.ridge || Math.abs(a.x - x) - Math.abs(b.x - x))[0] ?? null;
}

export function questionFor(p: Peak): string {
  if (p.paused) return `What happened to ${p.id} (${p.label}) before it was paused?`;
  if (isMaterial(p)) return `Why did ROAS ${(p.changePct ?? 0) < 0 ? 'drop' : 'rise'} for ${p.id} (${p.label}) last week?`;
  return `How did ${p.id} (${p.label}) perform last week compared to the week before?`;
}
