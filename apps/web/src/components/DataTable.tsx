import type { Finding } from '@copilot/shared';
import { useState } from 'react';
import { parseStepRef, useEvidence } from '../lib/evidence';
import { causeHeadline, changeSentiment, formatChange, formatMetric, metricInfo, type Sentiment, SOURCE_LABELS, type SourceKind } from '../lib/format';
import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon, ChevronIcon, SOURCE_ICON } from './icons';

const TONE: Record<Sentiment, string> = { good: 'text-pos', bad: 'text-neg', neutral: 'text-ink' };
const BAR: Record<Sentiment, string> = { good: 'bg-pos', bad: 'bg-neg', neutral: 'bg-muted' };
const SENTIMENT_TEXT: Record<Sentiment, string> = { good: 'improvement', bad: 'deterioration', neutral: 'no material change' };

/** Before vs after as two hairline bars on a shared scale: the size of the move at a glance. */
function MiniBars({ before, after, sentiment }: { before: number; after: number; sentiment: Sentiment }) {
  const max = Math.max(Math.abs(before), Math.abs(after));
  if (max === 0 || before < 0 || after < 0) return null;
  return (
    <span className="mt-2.5 block w-full space-y-1" aria-hidden>
      <span className="block h-1.5 rounded-full bg-rule-strong" style={{ width: `${(before / max) * 100}%` }} />
      <span className={`block h-1.5 rounded-full ${BAR[sentiment]}`} style={{ width: `${(after / max) * 100}%` }} />
    </span>
  );
}

/** Which system each step read, by step number. */
export type StepSources = ReadonlyMap<number, SourceKind>;

function EvidenceLinks({ refs, sources }: { refs: string[]; sources: StepSources }) {
  const { setHighlighted, focus } = useEvidence();
  return (
    <span className="flex flex-wrap gap-1.5">
      {refs.map((ref) => {
        const step = parseStepRef(ref);
        if (step === null) return <span key={ref} className="text-xs text-faint">{ref}</span>;
        const kind = sources.get(step);
        const Icon = kind ? SOURCE_ICON[kind] : null;
        return (
          <button
            key={ref}
            type="button"
            data-testid="evidence-link"
            data-step={step}
            title={`Show step ${step} in the trace`}
            aria-label={`Show step ${step} in the trace`}
            onMouseEnter={() => setHighlighted(step)}
            onMouseLeave={() => setHighlighted(null)}
            onFocus={() => setHighlighted(step)}
            onBlur={() => setHighlighted(null)}
            onClick={() => focus(step)}
            className="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-wash px-2.5 py-1 text-xs font-medium text-accent transition-colors hover:border-accent hover:bg-accent hover:text-accent-ink"
          >
            {Icon && <Icon size={12} />}
            {kind ? `${SOURCE_LABELS[kind]}, step ${step}` : `Step ${step}`}
          </button>
        );
      })}
    </span>
  );
}

function Cause({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const { headline, hasMore } = causeHeadline(text);
  return (
    <div className="min-w-0">
      <p className="max-w-[68ch] text-[15px] leading-relaxed" title={open ? undefined : text}>
        {open ? text : headline}
      </p>
      {hasMore && (
        <button
          type="button"
          data-testid="finding-expand"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-0.5 inline-flex items-center gap-0.5 text-xs font-medium text-muted hover:text-ink"
        >
          <ChevronIcon size={12} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
          {open ? 'Less' : 'Full explanation'}
        </button>
      )}
    </div>
  );
}

const NO_SOURCES: StepSources = new Map();

/** One entry per finding, led by the size of the change: that is the question people came with. */
export function DataTable({ findings, sources = NO_SOURCES }: { findings: Finding[]; sources?: StepSources }) {
  if (findings.length === 0) {
    return (
      <p data-testid="findings-empty" className="rounded-xl border border-dashed border-rule-strong px-4 py-3 text-muted">
        Nothing unusual to report for this question.
      </p>
    );
  }
  return (
    <ol data-testid="findings-table" className="findings">
      {findings.map((f, i) => {
        const sentiment = changeSentiment(f.metric, f.changePct);
        const Arrow = f.changePct === null || f.changePct === 0 ? null : f.changePct > 0 ? ArrowUpIcon : ArrowDownIcon;
        return (
          <li key={`${f.campaignId}-${f.metric}-${i}`} data-testid="finding-row" className="finding">
            <div className="finding-numbers">
              <p className={`finding-change ${TONE[sentiment]}`} title={SENTIMENT_TEXT[sentiment]}>
                {Arrow && <Arrow size={24} />}
                <span data-testid="finding-change" data-sentiment={sentiment}>
                  {formatChange(f.changePct)}
                </span>
                <span className="sr-only">{SENTIMENT_TEXT[sentiment]}</span>
              </p>
              <p className="flex items-center gap-1.5 text-[15px] whitespace-nowrap tabular-nums">
                <span className="mr-1 text-muted">{metricInfo(f.metric).label}</span>
                <span className="text-muted" title={String(f.before ?? '')}>{formatMetric(f.metric, f.before)}</span>
                <ArrowRightIcon size={13} className="shrink-0 text-faint" aria-label="to" />
                <span className="font-semibold" title={String(f.after ?? '')}>{formatMetric(f.metric, f.after)}</span>
              </p>
              {f.before !== null && f.after !== null && <MiniBars before={f.before} after={f.after} sentiment={sentiment} />}
            </div>
            <div className="min-w-0 space-y-3">
              <h4>
                {f.campaignName} <span className="num text-xs font-normal text-muted">{f.campaignId}</span>
              </h4>
              <Cause text={f.likelyCause} />
              <EvidenceLinks refs={f.evidence} sources={sources} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
