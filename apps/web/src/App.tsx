import type { ProviderName } from '@copilot/shared';
import { useEffect, useState } from 'react';
import { ApiRequestError } from './api/client';
import { useCampaigns, useCreateRun, useHealth, useResumeRun, useRun, useRuns } from './api/hooks';
import { AnswerCard } from './components/AnswerCard';
import { Landscape, SourceGuide } from './components/Landscape';
import { ChatInput } from './components/ChatInput';
import { RunHistory } from './components/RunHistory';
import { StepTrace } from './components/StepTrace';
import { getApiKey } from './lib/apiKeys';
import { DatabaseIcon, HistoryIcon, MoonIcon, SparkIcon, PlusIcon } from './components/icons';
import { EvidenceProvider } from './lib/evidence';

// The selected run lives in the URL hash so a reload or a shared link reopens it.
function readRunFromHash(): string | null {
  const m = /^#\/runs\/([0-9a-f-]{36})$/i.exec(window.location.hash);
  return m?.[1] ?? null;
}

function useSelectedRun(): [string | null, (id: string | null) => void] {
  const [id, setId] = useState<string | null>(readRunFromHash);
  useEffect(() => {
    const onHash = () => setId(readRunFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const select = (next: string | null) => {
    window.location.hash = next ? `/runs/${next}` : '';
    setId(next);
  };
  return [id, select];
}

const dataDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function jump(id: string) {
  const section = document.getElementById(id);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}

export function App() {
  const [selectedId, select] = useSelectedRun();
  const health = useHealth();
  const campaigns = useCampaigns();
  const runs = useRuns();
  const run = useRun(selectedId);
  const createRun = useCreateRun((id) => select(id));
  const resumeRun = useResumeRun(selectedId);

  const serverDefault = health.data?.provider.name ?? 'anthropic';
  // The server decides what is offered (the scripted provider only when it runs on it) and which need a user key.
  const providers = health.data?.providers ?? [];

  const submitError =
    createRun.error instanceof ApiRequestError
      ? createRun.error.message
      : createRun.error
        ? 'Could not reach the server. Is the API running?'
        : null;

  const [dark, setDark] = useState(() => {
    let preference;
    try {
      preference = localStorage.getItem('theme');
    } catch {
      /* Storage disabled */
    }
    return preference ? preference === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  });
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [selectedId]);

  function reset() {
    select(null);
    window.scrollTo(0, 0);
    requestAnimationFrame(() => {
      const field = document.querySelector('textarea');
      if (field) {
        field.form?.reset();
        field.focus({ preventScroll: true });
      }
    });
  }

  return (
    <EvidenceProvider>
      <header className="top">
        <nav className="wrap" aria-label="Workspace">
          <button
            className="brand"
            onClick={() => {
              select(null);
              window.scrollTo(0, 0);
            }}
          >
            <span aria-hidden>
              <i />
              <i />
              <i />
            </span>
            UA Campaign Copilot
          </button>
          {selectedId ? (
            <button onClick={reset} data-testid="new-question" aria-label="New question">
              <PlusIcon />
              <span>New question</span>
            </button>
          ) : (
            <button onClick={() => jump('sources')} aria-label="Data sources">
              <DatabaseIcon />
              <span>Data sources</span>
            </button>
          )}
          <button onClick={() => jump('history')} aria-label="History">
            <HistoryIcon />
            <span>History</span>
          </button>
          <button
            aria-label="Dark mode"
            aria-pressed={dark}
            onClick={() => {
              try {
                localStorage.setItem('theme', dark ? 'light' : 'dark');
              } catch {
                /* Session only */
              }
              setDark(!dark);
            }}
          >
            {dark ? <SparkIcon /> : <MoonIcon />}
          </button>
        </nav>
      </header>
      <main className={selectedId ? 'workspace wrap' : 'home'}>
        <div className={selectedId ? 'analysis' : 'wrap'}>
          {!selectedId && (
            <section className="hero">
              <div className="intro">
                <div className="eyebrow">
                  <i /> Campaign intelligence
                </div>
                <h1>
                  What changed,
                  <br />
                  and <em>why?</em>
                </h1>
                <p>Ask about your acquisition campaigns in plain language. Get answers backed by evidence from three data sources.</p>
              </div>
              <Landscape />
            </section>
          )}
          {selectedId && <h1 className="sr-only">Campaign analysis</h1>}
          <div className="entry">
            {health.isLoading && (
              <div className="composer skeleton" role="status">
                Connecting to Copilot…
              </div>
            )}
            {health.data && (
              <ChatInput
                key={serverDefault}
                runId={selectedId}
                compact={selectedId !== null}
                providers={providers}
                defaultProvider={serverDefault}
                submitting={createRun.isPending}
                error={submitError}
                onSubmit={(question, provider, apiKey) => createRun.mutate({ body: { question, provider }, apiKey })}
              />
            )}
            {health.isError && (
              <p role="alert" className="rounded-lg border border-neg/30 bg-neg-wash px-4 py-3 text-[13px] text-neg">
                Copilot could not connect to the server.{' '}
                <button
                  className="underline"
                  onClick={() => {
                    void health.refetch();
                    void campaigns.refetch();
                    void runs.refetch();
                  }}
                >
                  Try again
                </button>
              </p>
            )}
          </div>
          {selectedId && run.isLoading && <p className="text-[13px] text-muted">Loading run…</p>}
          {selectedId && run.isError && (
            <p role="alert" className="text-[13px] text-neg">
              This run could not be loaded. It may have been deleted.
            </p>
          )}
          {run.data && (
            <AnswerCard
              run={run.data}
              resume={{
                // Resume needs the same user key again if the server has none for this provider.
                onResume: () => resumeRun.mutate(getApiKey(run.data.provider as ProviderName)),
                resuming: resumeRun.isPending,
                error: resumeRun.error ? resumeRun.error.message : null,
              }}
            />
          )}
        </div>
        {selectedId && (
          <aside className="trace">
            <StepTrace run={run.data} />
          </aside>
        )}
      </main>
      {!selectedId && <SourceGuide />}
      <section id="history" className="wrap" aria-labelledby="history-heading" tabIndex={-1}>
        <h2 id="history-heading">Question history</h2>
        <p data-testid="data-context" className="text-muted">
          {campaigns.data && `${campaigns.data.campaigns.length} campaigns, data through ${dataDate(campaigns.data.dataEndDate)}`}
        </p>
        {runs.isError && <p role="alert">Could not load history.</p>}
        <RunHistory
          runs={runs.data}
          loading={runs.isLoading}
          selectedId={selectedId}
          onSelect={(id) => {
            select(id);
            window.scrollTo(0, 0);
          }}
          onNew={reset}
        />
      </section>
    </EvidenceProvider>
  );
}
