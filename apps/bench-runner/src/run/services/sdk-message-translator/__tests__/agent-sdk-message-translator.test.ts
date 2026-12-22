import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

  it('caps a use above the whole limit', () => {
    const line = translator.rateLimit(
      fixtures.rateLimit({ status: 'rejected', utilization: 1.04 }),
    );

    expect(line?.utilization).toBe(1);
  });

  it.each([7, 'x'.repeat(65)])(
    'leaves out only an unreadable limit type',
    (rateLimitType) => {
      const line = translator.rateLimit(
        fixtures.rateLimit({ status: 'rejected', rateLimitType }),
      );

      expect(line).toEqual({
        type: 'rate_limit',
        status: 'rejected',
        observedAt,
      });
    },
  );

  it('drops a reading whose status Dash does not know', () => {
    expect(
      translator.rateLimit(fixtures.rateLimit({ status: 'throttled' })),
    ).toBeNull();
  });
});

describe('AgentSdkMessageTranslator reset time', () => {
  it('leaves out only a reset time beyond what an ISO instant holds', () => {
    const line = translator.rateLimit(
      fixtures.rateLimit({
        status: 'rejected',
        resetsAt: 1_767_240_000_000,
      }),
    );

    expect(line).not.toHaveProperty('resetsAt');
    expect(line).toEqual({
      type: 'rate_limit',
      status: 'rejected',
      observedAt,
    });
  });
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
