import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { rateLimitLineSchema } from '#src/protocol/contracts/rate-limit-line.schema.ts';
import { AgentSdkMessageTranslator } from '#src/run/services/sdk-message-translator/agent-sdk-message-translator.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';

const translator = new AgentSdkMessageTranslator();
const fixtures = new SdkFixtures();
const observedAt = '2026-01-01T00:00:00.000Z';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(observedAt));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AgentSdkMessageTranslator rate limit', () => {
  it('reports the reading with the reset time as an ISO instant', () => {
    const line = translator.rateLimit(
      fixtures.rateLimit({
        status: 'allowed_warning',
        utilization: 0.82,
        resetsAt: 1_767_240_000,
        rateLimitType: 'seven_day',
      }),
    );

    expect(line).toEqual({
      type: 'rate_limit',
      status: 'allowed_warning',
      utilization: 0.82,
      resetsAt: '2026-01-01T04:00:00.000Z',
      rateLimitType: 'seven_day',
      observedAt,
    });
  });

  it('reports a bare status', () => {
    expect(
      translator.rateLimit(fixtures.rateLimit({ status: 'rejected' })),
    ).toStrictEqual({
      type: 'rate_limit',
      status: 'rejected',
      observedAt,
    });
  });

  it.each([0, 1.04])('relays a utilization of %s as read', (utilization) => {
    const line = translator.rateLimit(
      fixtures.rateLimit({ status: 'rejected', utilization }),
    );

    expect(line?.utilization).toBe(utilization);
    expect(rateLimitLineSchema.parse(line)).toMatchObject({ utilization });
  });

  it.each([
    { utilization: -0.1 },
    { utilization: 'most' },
    { resetsAt: -1 },
    { resetsAt: 1_767_240_000_000 },
    { rateLimitType: 7 },
    { rateLimitType: 'x'.repeat(65) },
  ])('leaves out only the unreadable field of %o', (unreadable) => {
    const line = translator.rateLimit(
      fixtures.rateLimit({ status: 'rejected', ...unreadable }),
    );

    expect(JSON.parse(JSON.stringify(line))).toStrictEqual({
      type: 'rate_limit',
      status: 'rejected',
      observedAt,
    });
  });
});

describe('AgentSdkMessageTranslator rate limit status', () => {
  it.each(['throttled', 'x'.repeat(64)])(
    'relays the unknown status %s unchanged',
    (status) => {
      const line = translator.rateLimit(fixtures.rateLimit({ status }));

      expect(rateLimitLineSchema.parse(line).status).toBe(status);
    },
  );

  it.each(['', 'x'.repeat(65), 7, undefined])(
    'drops a reading with the status %o',
    (status) => {
      expect(translator.rateLimit(fixtures.rateLimit({ status }))).toBeNull();
    },
  );
});

describe('AgentSdkMessageTranslator failure', () => {
  it('fails the run on a refused token only', () => {
    const refused = fixtures.assistant({
      content: [],
      error: 'authentication_failed',
    });
    const overloaded = fixtures.assistant({
      content: [],
      error: 'overloaded',
    });

    expect(translator.failure(refused)?.failureCode).toBe('claude_auth_failed');
    expect(translator.failure(overloaded)).toBeNull();
  });
});

describe('AgentSdkMessageTranslator commands', () => {
  const commands = [{ name: 'greet', description: 'Greets', argumentHint: '' }];

  it('reads the full list of a commands change', () => {
    const changed = fixtures.commandsChanged(commands);

    expect(translator.commandsChanged(changed)).toEqual(commands);
    expect(translator.commandsChanged(fixtures.init({}))).toBeNull();
  });

  it('reads the terminal-only commands an init names, or none', () => {
    const named = fixtures.init({ terminalSlashCommands: ['doctor'] });

    expect(translator.terminalCommands(named)).toEqual(['doctor']);
    expect(translator.terminalCommands(fixtures.init({}))).toEqual([]);
    expect(
      translator.terminalCommands(fixtures.success({ result: 'ok' })),
    ).toBeNull();
  });
});
