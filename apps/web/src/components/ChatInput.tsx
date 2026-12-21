import type { ProviderName } from '@copilot/shared';
import { type FormEvent, type KeyboardEvent, useEffect, useState } from 'react';
import { clearApiKey, getApiKey, setApiKey } from '../lib/apiKeys';
import { PROVIDER_LABELS } from '../lib/format';
import { ArrowUpIcon, Spinner, ShieldIcon, TrendIcon, UsersIcon } from './icons';

export const EXAMPLE_QUESTIONS = [
  'Which 3 campaigns had the biggest ROAS drop last week compared to the week before, and why?',
  'Is cmp_007 performing worse because of fraud?',
  'Which campaigns have good install volume but poor user quality?',
];

export interface ProviderOption {
  name: ProviderName;
  /** False when the server has no key for this provider and the user must enter one. */
  serverKey: boolean;
}

interface Props {
  /** Once an answer is on screen the form shrinks so the answer gets the space. */
  compact: boolean;
  runId?: string | null;
  providers: ProviderOption[];
  defaultProvider: ProviderName;
  submitting: boolean;
  error: string | null;
  onSubmit: (question: string, provider: ProviderName, apiKey: string | null) => void;
  /** A question prepared elsewhere on the page; the nonce lets the same one be sent twice. */
  draft?: { text: string; nonce: number } | null;
  onOpenSample?: () => void;
}

const KEY_HINTS: Partial<Record<ProviderName, string>> = { anthropic: 'sk-ant-…', nebius: 'Token Factory key' };
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function ChatInput({ compact, runId, providers, defaultProvider, submitting, error, onSubmit, draft, onOpenSample }: Props) {
  const [question, setQuestion] = useState('');
  useEffect(() => {
    if (runId) setQuestion('');
  }, [runId]);
  useEffect(() => {
    if (!draft) return;
    setQuestion(draft.text);
    document.getElementById('question')?.focus();
  }, [draft]);
  // Null until the user picks: the form is usable before the server has said what its default is.
  const [chosen, setChosen] = useState<ProviderName | null>(null);
  const provider = chosen ?? defaultProvider;
  const [keyDraft, setKeyDraft] = useState('');
  // Keys live in sessionStorage; this only makes React read it again after a change.
  const [, setKeyVersion] = useState(0);
  const savedKey = getApiKey(provider);
  const needsKey = providers.find((p) => p.name === provider)?.serverKey === false;
  const activeKey = needsKey ? keyDraft.trim() || savedKey : null;
  const canSubmit = question.trim().length >= 3 && !submitting && (!needsKey || Boolean(activeKey));

  const choose = (p: ProviderName) => {
    setChosen(p);
    setKeyDraft('');
  };
  const forget = () => {
    clearApiKey(provider);
    setKeyDraft('');
    setKeyVersion((v) => v + 1);
  };
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;
    if (needsKey && keyDraft.trim()) {
      setApiKey(provider, keyDraft.trim());
      setKeyDraft('');
    }
    onSubmit(question.trim(), provider, activeKey);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
  };

  return (
    <form onReset={() => setQuestion('')} onSubmit={submit} aria-label="Ask a question" className="space-y-3">
      <label htmlFor="question" className="sr-only">
        {compact ? 'Ask another question' : 'Ask about your campaigns'}
      </label>
      <div className="composer">
        <textarea
          id="question"
          data-testid="question-input"
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={compact ? 'Ask another question' : 'Ask anything about your campaigns…'}
          className="block w-full resize-none bg-transparent leading-relaxed placeholder:text-faint focus:outline-none"
        />

        <div className="toolbar">
          <fieldset className="flex items-center gap-2" data-testid="provider-select">
            <legend className="sr-only">Model</legend>
            <span className="text-xs font-medium text-muted" aria-hidden>
              Model
            </span>
            <div className="inline-flex rounded-md border border-rule bg-sunken p-0.5">
              {providers.map(({ name: p }) => (
                <label
                  key={p}
                  className={`cursor-pointer rounded-[5px] px-3 py-1 text-[13px] font-medium transition-colors has-focus-visible:outline-2 has-focus-visible:outline-accent ${
                    provider === p ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(16,24,40,0.12)]' : 'text-muted hover:text-ink'
                  }`}
                >
                  <input
                    type="radio"
                    name="provider"
                    value={p}
                    checked={provider === p}
                    onChange={() => choose(p)}
                    data-testid={`provider-option-${p}`}
                    className="sr-only"
                  />
                  {PROVIDER_LABELS[p]}
                </label>
              ))}
            </div>
          </fieldset>

          {needsKey &&
            (savedKey && !keyDraft ? (
              <span data-testid="api-key-saved" className="flex items-center gap-2 text-xs text-muted">
                Using your {PROVIDER_LABELS[provider]} key for this tab
                <button type="button" data-testid="api-key-forget" onClick={forget} className="font-medium text-accent hover:underline">
                  Forget key
                </button>
              </span>
            ) : (
              <label className="flex min-w-48 flex-1 items-center gap-2">
                <span className="text-xs font-medium whitespace-nowrap text-muted">API key</span>
                <input
                  type="password"
                  data-testid="api-key-input"
                  autoComplete="off"
                  spellCheck={false}
                  value={keyDraft}
                  onChange={(e) => setKeyDraft(e.target.value)}
                  placeholder={KEY_HINTS[provider] ?? 'API key'}
                  aria-describedby="api-key-note"
                  className="num min-w-0 flex-1 rounded-md border border-rule bg-surface px-2 py-1 text-xs focus:border-accent focus:outline-none"
                />
              </label>
            ))}

          <div className="ml-auto flex items-center gap-3">
            <button
              type="submit"
              data-testid="submit-question"
              title={isMac ? '⌘ Enter' : 'Ctrl Enter'}
              disabled={!canSubmit}
              className="inline-flex items-center font-semibold hover:brightness-110 disabled:cursor-not-allowed"
            >
              {submitting ? 'Asking…' : 'Ask Copilot'}
              {submitting ? <Spinner /> : <ArrowUpIcon size={17} />}
            </button>
          </div>
        </div>
      </div>

      {needsKey && !savedKey && (
        <p id="api-key-note" className="text-xs text-muted">
          Bring your own {PROVIDER_LABELS[provider]} key. It stays in this browser tab, is sent only with your questions, and is never saved on the
          server.
          {onOpenSample && (
            <>
              {' '}
              No key?{' '}
              <button type="button" className="link" data-testid="open-sample" onClick={onOpenSample}>
                See a sample answer
              </button>
            </>
          )}
        </p>
      )}

      {error && (
        <p role="alert" data-testid="submit-error" className="text-sm text-neg">
          {error}
        </p>
      )}

      {!compact && (
        <section className="examples" aria-label="Example questions">
          <h2>Or start with one of these</h2>
          {EXAMPLE_QUESTIONS.map((q, i) => {
            const Icon = [TrendIcon, ShieldIcon, UsersIcon][i] ?? TrendIcon;
            return (
              <button
                key={q}
                type="button"
                data-testid={`example-question-${i}`}
                onClick={() => {
                  setQuestion(q);
                  document.getElementById('question')?.focus();
                }}
              >
                <Icon size={18} />
                {q}
              </button>
            );
          })}
        </section>
      )}
    </form>
  );
}
