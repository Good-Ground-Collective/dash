import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import {
  reportedBy,
  reporterOwnerId,
  SessionSummaryWorkflowsFixture,
  settle,
} from '#src/summaries/__tests__/support/session-summary-workflows-fixture.ts';
import { SummaryWorkflowsNotRegisteredError } from '#src/summaries/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const fixture = new SessionSummaryWorkflowsFixture({ timeoutMs: 1000 });
const { openai, spend, workflows } = fixture;

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({
      databaseUrl,
      database: 'dash_test_session_summary_workflows',
    });
  }
});

beforeEach(async () => {
  fixture.begin();
  await fixture.settings.setEnabled({
    userId: reporterOwnerId,
    enabled: false,
  });
});

afterEach(async () => {
  fixture.end();
  if (databaseUrl !== null) {
    await fixture.untilSettled();
  }
});

afterAll(async () => {
  await fixture.stop();
});

describe('DbosSessionSummaryWorkflows before registration', () => {
  it('refuses to activate', async () => {
    const unregistered = new SessionSummaryWorkflowsFixture().workflows;

    await expect(unregistered.activate()).rejects.toThrow(
      SummaryWorkflowsNotRegisteredError,
    );
  });
});

const published = {
  type: 'agent.session.updated',
  audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
};

describe.skipIf(databaseUrl === null)('DbosSessionSummaryWorkflows', () => {
  it('writes a one-line summary beside the original for a person who turned summaries on', async () => {
    await fixture.enableFor(reporterOwnerId);
    openai.replyWithText({ text: ' Fixed the flaky sync test.\n' });
    const state = await fixture.finishTurn({
      sessionId: 'session-written',
      summary: 'I traced the flake to a race in the sync loop and fixed it.',
    });

    await workflows.request({ state });

    await vi.waitFor(async () => {
      expect(await fixture.stateOf('session-written')).toMatchObject({
        summary: 'I traced the flake to a race in the sync loop and fixed it.',
        shortSummary: 'Fixed the flaky sync test.',
      });
      expect(fixture.events).toMatchObject([published]);
    }, settle);
    expect(spend.recorded).toMatchObject([
      {
        workspaceId: foundingWorkspaceId,
        userId: reporterOwnerId,
        status: 'written',
        model: 'gpt-test-2026-11-01',
      },
    ]);
  }, 30_000);

  it('never sends a fenced code block to the provider', async () => {
    await fixture.enableFor(reporterOwnerId);
    openai.replyWithText({ text: 'Added a retry to the sync loop.' });
    const state = await fixture.finishTurn({
      sessionId: 'session-fenced',
      summary:
        'Added a retry.\n```ts\nconst secretToken = readSecret();\n```\nTests pass.\n~~~\nrm -rf everything\n~~~',
    });

    await workflows.request({ state });

    await vi.waitFor(() => {
      expect(openai.requests).toHaveLength(1);
    }, settle);
    const [request] = openai.requests;
    expect(request?.input).toContain('Added a retry.');
    expect(request?.input).toContain('Tests pass.');
    expect(request?.input).not.toMatch(
      /secretToken|readSecret|rm -rf|```|~~~/u,
    );
  }, 30_000);

  it('leaves the original alone and calls no model while the person has summaries off', async () => {
    const state = await fixture.finishTurn({
      sessionId: 'session-off',
      summary: 'Finished the migration.',
    });

    await workflows.request({ state });
    await fixture.untilSettled();

    expect(openai.requests).toHaveLength(0);
    expect(await fixture.stateOf('session-off')).toMatchObject({
      summary: 'Finished the migration.',
      shortSummary: null,
    });
  }, 30_000);
});

describe.skipIf(databaseUrl === null)(
  'DbosSessionSummaryWorkflows queued without a workspace',
  () => {
    it('reads and saves the session in the workspace of the account that reported it', async () => {
      await fixture.enableFor(reporterOwnerId);
      openai.replyWithText({ text: 'Fixed the sync loop.' });
      await fixture.finishTurn({
        sessionId: 'session-unscoped',
        summary: 'I fixed the sync loop.',
      });
      const found = vi.spyOn(fixture.sessions, 'findOwn');
      const saved = vi.spyOn(fixture.sessions, 'saveShortSummary');
      const scoped = expect.objectContaining({
        workspaceId: foundingWorkspaceId,
        sessionId: 'session-unscoped',
      });

      await fixture.queueWithoutWorkspace({
        reportedBy,
        sessionId: 'session-unscoped',
      });

      await vi.waitFor(() => {
        expect(fixture.events).toMatchObject([published]);
      }, settle);
      expect(found).toHaveBeenCalledWith(scoped);
      expect(saved).toHaveBeenCalledWith(scoped);
      expect(await fixture.stateOf('session-unscoped')).toMatchObject({
        shortSummary: 'Fixed the sync loop.',
      });
      found.mockRestore();
      saved.mockRestore();
    }, 30_000);

    it('leaves the sessions alone when the reporting account has no workspace', async () => {
      const found = vi.spyOn(fixture.sessions, 'findOwn');

      await fixture.queueWithoutWorkspace({
        reportedBy: 'no-such-account',
        sessionId: 'session-orphaned',
      });
      await fixture.untilSettled();

      expect(found).not.toHaveBeenCalled();
      expect(await DBOS.listWorkflows({ status: ['ERROR'] })).toEqual([]);
      found.mockRestore();
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'DbosSessionSummaryWorkflows debouncing',
  () => {
    it('summarises a session that finishes several turns in a row once, from its newest message', async () => {
      await fixture.enableFor(reporterOwnerId);
      openai.replyWithText({ text: 'Shipped the third thing.' });
      const first = await fixture.finishTurn({
        sessionId: 'session-debounced',
        seq: 0,
        summary: 'Shipped the first thing.',
      });
      await workflows.request({ state: first });
      await fixture.finishTurn({
        sessionId: 'session-debounced',
        seq: 1,
        summary: 'Shipped the second thing.',
      });
      const third = await fixture.finishTurn({
        sessionId: 'session-debounced',
        seq: 2,
        summary: 'Shipped the third thing.',
      });

      await workflows.request({ state: third });

      await vi.waitFor(async () => {
        expect((await fixture.stateOf('session-debounced'))?.shortSummary).toBe(
          'Shipped the third thing.',
        );
      }, settle);
      expect(openai.requests).toHaveLength(1);
      expect(openai.requests[0]?.input).toContain('third');
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'DbosSessionSummaryWorkflows failing',
  () => {
    it('gives up after a bounded number of tries, keeps the original and still meters the spend', async () => {
      await fixture.enableFor(reporterOwnerId);
      openai.replyWithError(500).replyWithError(500).replyWithError(500);
      const state = await fixture.finishTurn({
        sessionId: 'session-failing',
        summary: 'Wrote the report.',
      });

      await workflows.request({ state });

      await vi.waitFor(() => {
        expect(spend.recorded).toHaveLength(1);
      }, settle);
      expect(openai.requests).toHaveLength(3);
      expect(spend.recorded[0]).toMatchObject({ status: 'failed' });
      expect(await fixture.stateOf('session-failing')).toMatchObject({
        summary: 'Wrote the report.',
        shortSummary: null,
      });
      expect(fixture.events).toEqual([]);
    }, 30_000);

    it('recovers when a retry succeeds', async () => {
      await fixture.enableFor(reporterOwnerId);
      openai.replyWithError(500).replyWithText({ text: 'Wrote the report.' });
      const state = await fixture.finishTurn({
        sessionId: 'session-retried',
        summary: 'I wrote the whole report.',
      });

      await workflows.request({ state });

      await vi.waitFor(async () => {
        expect((await fixture.stateOf('session-retried'))?.shortSummary).toBe(
          'Wrote the report.',
        );
      }, settle);
      expect(openai.requests).toHaveLength(2);
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'DbosSessionSummaryWorkflows at the monthly budget',
  () => {
    it('calls no model once the month is used up', async () => {
      await fixture.enableFor(reporterOwnerId);
      await fixture.useUpBudget();
      const state = await fixture.finishTurn({
        sessionId: 'session-capped',
        summary: 'Done at last.',
      });

      await workflows.request({ state });
      await fixture.untilSettled();

      expect(openai.requests).toHaveLength(0);
      expect(await fixture.stateOf('session-capped')).toMatchObject({
        shortSummary: null,
      });
    }, 30_000);

    it('still calls the model for another workspace', async () => {
      await fixture.enableFor(reporterOwnerId);
      openai.replyWithText({ text: 'Fixed the sync loop.' });
      await fixture.useUpBudget();
      const state = await fixture.finishTurn({
        sessionId: 'session-elsewhere',
        summary: 'I fixed the sync loop.',
        workspaceId: '00000000-0000-4000-8000-0000000000b0',
      });

      await workflows.request({ state });
      await fixture.untilSettled();

      expect(openai.requests).toHaveLength(1);
      expect(await fixture.stateOf('session-elsewhere')).toMatchObject({
        shortSummary: 'Fixed the sync loop.',
      });
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'DbosSessionSummaryWorkflows off the heartbeat path',
  () => {
    it('stores a finishing heartbeat at once while the model call it caused never answers', async () => {
      await fixture.enableFor(reporterOwnerId);
      openai.replyNever();
      const asked = performance.now();

      const reported = await fixture.report({
        sessionId: 'session-slow',
        summary: 'Slow one.',
      });

      expect(reported.outcome).toBe('created');
      expect(performance.now() - asked).toBeLessThan(500);
      expect(openai.requests).toHaveLength(0);
      await vi.waitFor(() => {
        expect(openai.requests).toHaveLength(1);
      }, settle);
      await vi.waitFor(() => {
        expect(spend.recorded).toMatchObject([{ status: 'failed' }]);
      }, settle);
      expect(await fixture.stateOf('session-slow')).toMatchObject({
        summary: 'Slow one.',
        shortSummary: null,
      });
    }, 30_000);
  },
);
