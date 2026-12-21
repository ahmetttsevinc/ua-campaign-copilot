import { AgentRun } from '@copilot/shared';
import { describe, expect, it } from 'vitest';
import { layoutPeaks, peakAt, questionFor, roasScale, summitTop } from '../src/lib/landscape';
import sample from '../src/sample/run.json';
import { pulse } from './fixtures';

const peaks = layoutPeaks(pulse);
const peak = (id: string) => {
  const p = peaks.find((x) => x.id === id);
  if (!p) throw new Error(id);
  return p;
};

describe('landscape', () => {
  it('has a separate place for each of the 24 campaigns', () => {
    const base = pulse.campaigns[0];
    if (!base) throw new Error('fixture');
    const many = layoutPeaks({ ...pulse, campaigns: Array.from({ length: 24 }, (_, i) => ({ ...base, id: `cmp_${i}` })) });
    expect(many).toHaveLength(24);
    expect(new Set(many.map((p) => `${p.ridge}:${p.x}`)).size).toBe(24);
  });

  it('puts the biggest mover in front and makes height proportional to ROAS', () => {
    expect(peaks[0]).toMatchObject({ id: 'cmp_007', ridge: 2 });
    const p = peak('cmp_007');
    const scale = roasScale(peaks);
    const base = summitTop(p, 0, scale);
    expect((base - summitTop(p, p.after, scale)) / (base - summitTop(p, p.before, scale))).toBeCloseTo(0.4738 / 0.9318, 3);
  });

  it('finds the peak under the pointer', () => {
    const p = peak('cmp_007');
    const scale = roasScale(peaks);
    expect(peakAt(peaks, p.x, summitTop(p, p.after, scale), 'after', scale)?.id).toBe('cmp_007');
    expect(peakAt(peaks, 0.02, 0.02, 'after', scale)).toBeNull();
  });

  it('asks a question that fits what happened', () => {
    expect(questionFor(peak('cmp_007'))).toBe('Why did ROAS drop for cmp_007 (Tile Tide US) last week?');
    expect(questionFor(peak('cmp_001'))).toContain('How did cmp_001');
    expect(questionFor(peak('cmp_021'))).toContain('before it was paused');
  });
});

it('ships a sample answer that matches the current schema and cites real steps', () => {
  const run = AgentRun.parse(sample);
  const steps = new Set(run.steps.map((s) => `step_${s.stepNumber}`));
  expect(run.status).toBe('completed');
  expect(run.finalAnswer?.findings.flatMap((f) => f.evidence).every((e) => steps.has(e))).toBe(true);
});
