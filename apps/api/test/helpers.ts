import { type Config, parseConfig } from '../src/config.js';

export function testConfig(overrides: Record<string, string> = {}): Config {
  return parseConfig({
    NODE_ENV: 'test',
    LLM_PROVIDER: 'fake',
    // No injected faults or latency unless a test asks for them.
    ATTRIBUTION_FAILURE_RATE: '0',
    ATTRIBUTION_LATENCY_MS_MIN: '0',
    ATTRIBUTION_LATENCY_MS_MAX: '0',
    ...overrides,
  });
}
