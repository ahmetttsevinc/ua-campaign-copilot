import type { ProviderName } from '@copilot/shared';
import { useEffect, useState } from 'react';
import { ApiRequestError } from './api/client';
import { useCampaigns, useCreateRun, useHealth, usePulse, useResumeRun, useRun, useRuns, useSampleRun } from './api/hooks';
import { AnswerCard } from './components/AnswerCard';
import { ChatInput, type ProviderOption } from './components/ChatInput';
import { EvidenceThread } from './components/EvidenceThread';
import { DatabaseIcon, HistoryIcon, MoonIcon, PlusIcon, SparkIcon } from './components/icons';
import { Landscape } from './components/Landscape';
import { RunHistory } from './components/RunHistory';
import { SourceGuide } from './components/SourceGuide';
import { StepTrace } from './components/StepTrace';
import { getApiKey } from './lib/apiKeys';
import { EvidenceProvider } from './lib/evidence';
import { questionFor } from './lib/landscape';

const SAMPLE = 'sample';

// What is open lives in the URL hash so a reload or a shared link reopens it.
function readHash(): string | null {
  if (window.location.hash === `#/${SAMPLE}`) return SAMPLE;
  return /^#\/runs\/([0-9a-f-]{36})$/i.exec(window.location.hash)?.[1] ?? null;
}

function useOpenAnswer(): [string | null, (id: string | null) => void] {
  const [id, setId] = useState<string | null>(readHash);
  useEffect(() => {
    const onHash = () => setId(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const select = (next: string | null) => {
    window.location.hash = next === SAMPLE ? `/${SAMPLE}` : next ? `/runs/${next}` : '';
    setId(next);
  };
  return [id, select];
}

// Shown until the server answers, so typing can start at once. The server has the final say.
const ASSUMED_PROVIDERS: ProviderOption[] = [
  { name: 'anthropic', serverKey: false },
  { name: 'nebius', serverKey: false },
];

const dataDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function jump(id: string) {
  const section = document.getElementById(id);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}

export function App() {
  const [openId, select] = useOpenAnswer();
  const isSample = openId === SAMPLE;
  const selectedId = isSample ? null : openId;
  const [draft, setDraft] = useState<{ text: string; nonce: number } | null>(null);
  const health = useHealth();
  const campaigns = useCampaigns();
  const runs = useRuns();
  const pulse = usePulse();
  const liveRun = useRun(selectedId);
  const sampleRun = useSampleRun(isSample);
  const run = isSample ? sampleRun : liveRun;
  const createRun = useCreateRun((id) => select(id));
  const resumeRun = useResumeRun(selectedId);

  const serverDefault = health.data?.provider.name ?? 'anthropic';
  // The server decides what is offered (the scripted provider only when it runs on it) and which need a user key.
  const providers = health.data?.providers ?? ASSUMED_PROVIDERS;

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
  }, [openId]);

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

  const openSample = () => select(SAMPLE);
  const composer = (
    <div className="entry">
      <ChatInput
        runId={openId}
        compact={openId !== null}
        providers={providers}
        defaultProvider={serverDefault}
        submitting={createRun.isPending}
        error={submitError}
        draft={draft}
        onSubmit={(question, provider, apiKey) => createRun.mutate({ body: { question, provider }, apiKey })}
        {...(isSample ? {} : { onOpenSample: openSample })}
      />
      {health.isError && (
        <p role="alert" className="mt-3 rounded-xl border border-neg/30 bg-neg-wash px-4 py-3 text-neg">
          Copilot could not connect to the server.{' '}
          <button
            className="underline"
            onClick={() => {
              void health.refetch();
              void campaigns.refetch();
              void pulse.refetch();
              void runs.refetch();
            }}
          >
            Try again
          </button>
        </p>
      )}
    </div>
  );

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
          {openId ? (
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

      {openId ? (
        <main className="answer-page">
          <div className="horizon" aria-hidden>
            <Landscape pulse={pulse.data} pinned={run.data?.finalAnswer?.findings.map((f) => f.campaignId) ?? []} />
          </div>
          <div className="workspace wrap">
            <div className="analysis">
              {isSample && run.data && (
                <p data-testid="sample-note" className="sample-note">
                  {run.data.provider === 'fake'
                    ? 'This is a sample. The queries and numbers are real results from the demo data; the wording was written in advance, not by a model.'
                    : 'This is a sample: a real answer, recorded earlier on the demo data.'}
                </p>
              )}
              {run.isLoading && <p className="text-muted">Loading the answer…</p>}
              {run.isError && (
                <p role="alert" className="text-neg">
                  This answer could not be loaded. It may have been deleted.
                </p>
              )}
              {run.data && (
                <AnswerCard
                  run={run.data}
                  {...(isSample
                    ? {}
                    : {
                        resume: {
                          // Resume needs the same user key again if the server has none for this provider.
                          onResume: () => resumeRun.mutate(getApiKey(run.data.provider as ProviderName)),
                          resuming: resumeRun.isPending,
                          error: resumeRun.error ? resumeRun.error.message : null,
                        },
                      })}
                />
              )}
              {composer}
            </div>
            <aside className="trace">
              <StepTrace run={run.data} />
            </aside>
          </div>
          <EvidenceThread />
        </main>
      ) : (
        <main className="home">
          <div className="wrap">
            <section className="hero">
              <div className="intro">
                <h1>
                  What changed,
                  <br />
                  and <em>why?</em>
                </h1>
                <p>Ask about your acquisition campaigns in plain language. Get answers backed by evidence from three data sources.</p>
              </div>
              <Landscape pulse={pulse.data} replay onPick={(p) => setDraft({ text: questionFor(p), nonce: Date.now() })} />
            </section>
            {composer}
          </div>
          <SourceGuide onOpenSample={openSample} />
        </main>
      )}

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
        />
      </section>
    </EvidenceProvider>
  );
}
