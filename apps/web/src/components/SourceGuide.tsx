import type { ReactNode } from 'react';
import { SOURCE_ICON } from './icons';

// One real day from the demo data (cmp_007, 1 Nov 2026), in the shape each system returns it.
const Id = ({ children }: { children: ReactNode }) => <mark>{children}</mark>;
const SOURCES = [
  {
    kind: 'internal',
    name: 'Your campaign database',
    detail: 'Spend and revenue. It shows what changed, not why.',
    record: (
      <>
        campaign_id  <Id>cmp_007</Id>
        {'\n'}spend        2,169.19{'\n'}revenue      1,091.68{'\n'}installs     1,323
      </>
    ),
  },
  {
    kind: 'attribution',
    name: 'The attribution provider',
    detail: 'Retention and purchases, under an ID of its own.',
    record: (
      <>
        {'{ "campaign_id": "'}
        <Id>af_61e6</Id>
        {'",\n  "installs": 1258,\n  "d7_retention": 0.1028,\n  "purchase_events": 46 }'}
      </>
    ),
  },
  {
    kind: 'fraud',
    name: 'The fraud vendor',
    detail: 'A daily CSV. Here, nearly a third of installs look suspicious.',
    record: (
      <>
        2026-11-01,<Id>cmp_007</Id>,US,{'\n'}0.3162,4.3,{'\n'}sp_4471;sp_9020
      </>
    ),
  },
] as const;

export function SourceGuide({ onOpenSample }: { onOpenSample: () => void }) {
  return (
    <section id="sources" className="wrap" aria-labelledby="source-heading" tabIndex={-1}>
      <header>
        <h2 id="source-heading">One campaign, three versions of the truth</h2>
        <p>
          The same campaign on the same day, as each system reports it. Copilot matches the IDs, joins the records and tells you which one explains the
          drop. Every number links back to where it came from.
        </p>
      </header>
      <ol>
        {SOURCES.map(({ kind, name, detail, record }) => {
          const Icon = SOURCE_ICON[kind];
          return (
            <li key={kind}>
              <pre tabIndex={0} aria-label={`Sample record from ${name.toLowerCase()}`}>{record}</pre>
              <h3>
                <Icon size={17} />
                {name}
              </h3>
              <p>{detail}</p>
            </li>
          );
        })}
      </ol>
      <button type="button" className="cta" onClick={onOpenSample}>
        See how the answer comes together
      </button>
    </section>
  );
}
