import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentProfileNotFoundError } from '#src/agent-profiles/errors.ts';
import type { AssignedAgentProfile } from '#src/agent-profiles/services/agent-profile-lookup/assigned-agent-profile.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import type { MissionReadinessCheck } from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import { LentClaudeCheck } from '#src/tasks/missions/services/mission-readiness-checks/claude-check.ts';
import { CheckedMissionReadiness } from '#src/tasks/missions/services/mission-readiness/mission-readiness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const passing: MissionReadinessCheck = {
  id: 'claude',
  blocksChatWhenUnanswered: true,
  run: async () => ({ status: 'pass', detail: null }),
};
const warning: MissionReadinessCheck = {
  id: 'bench',
  blocksChatWhenUnanswered: true,
  run: async () => ({ status: 'warn', detail: 'Careful.' }),
};

/** What a report over the fixture epic says about preparing it when no check has a say. */
const idle = {
  helps: false,
  available: true,
  reason: null,
  repository: 'acme/app',
  suggestedRepositories: [],
};

const request = {
  ownerUserId: 'ada',
  workspaceId: foundingWorkspaceId,
  objectiveId: 'E1',
  agentId: 'agent',
  ticketsInFlight: 1,
  log: { error: vi.fn() },
};

/** The readiness of a mission over an epic, with only the checks a test gives it. Its agent is found only in the workspace that asks. */
class Readiness {
  static of(
    checks: MissionReadinessCheck[],
    agent: AssignedAgentProfile | null = ProposedMissionFixtures.mission()
      .agent,
  ) {
    return new CheckedMissionReadiness({
      objectives: { find: async () => ProposedMissionFixtures.objective() },
      agents: {
        forWorkspace: async ({ workspaceId, agentProfileId }) =>
          workspaceId === request.workspaceId &&
          agentProfileId === request.agentId
            ? agent
            : null,
      },
      checks,
    });
  }
}

describe('CheckedMissionReadiness', () => {
  it('is ready when checks only warn', async () => {
    await expect(Readiness.of([warning, passing]).of(request)).resolves.toEqual(
      {
        ready: true,
        checks: [
          { id: 'bench', status: 'warn', detail: 'Careful.' },
          { id: 'claude', status: 'pass', detail: null },
        ],
        preparation: idle,
      },
    );
  });

  it.each([
    ['unknown', null],
    [
      'archived',
      { ...ProposedMissionFixtures.mission().agent, archived: true },
    ],
  ])('refuses an %s agent', async (_kind, agent) => {
    await expect(
      Readiness.of([passing], agent).of(request),
    ).rejects.toBeInstanceOf(AgentProfileNotFoundError);
  });
});

describe('CheckedMissionReadiness failing checks', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fails a check that errors, logs it and keeps the others', async () => {
    const failure = new TypeError('boom');
    const broken: MissionReadinessCheck = {
      id: 'github',
      blocksChatWhenUnanswered: true,
      run: () => Promise.reject(failure),
    };

    const report = await Readiness.of([broken, passing]).of(request);

    expect(report).toEqual({
      ready: false,
      checks: [
        {
          id: 'github',
          status: 'fail',
          detail: 'This check could not be run.',
        },
        { id: 'claude', status: 'pass', detail: null },
      ],
      preparation: {
        ...idle,
        available: false,
        reason: 'The GitHub check could not be run.',
      },
    });
    expect(request.log.error).toHaveBeenCalledWith(
      { err: failure, check: 'github' },
      'A mission readiness check failed to run',
    );
  });

  it.each([
    ['bench', 'The bench check could not be run.'],
    ['claude', 'The Claude token check could not be run.'],
  ] as const)('names the %s check as the reason', async (id, reason) => {
    const broken: MissionReadinessCheck = {
      id,
      blocksChatWhenUnanswered: true,
      run: () => Promise.reject(new TypeError('boom')),
    };

    const report = await Readiness.of([broken]).of(request);

    expect(report.preparation.reason).toBe(reason);
  });
});

describe('CheckedMissionReadiness picked Claude token', () => {
  it('makes a chat unavailable when the picked Claude token can’t be looked up', async () => {
    const claude = new LentClaudeCheck({
      tokens: {
        standingFor: async ({ claudeTokenId }) => {
          if (claudeTokenId !== undefined) {
            throw new TypeError('boom');
          }
          return {
            label: 'Usual',
            rejected: false,
            headroom: 0.75,
            resetsAt: null,
          };
        },
      },
    });

    const report = await Readiness.of([claude]).of({
      ...request,
      claudeTokenId: 'picked',
    });

    expect(report.preparation).toEqual({
      ...idle,
      available: false,
      reason: 'The Claude token check could not be run.',
    });
  });
});

describe('CheckedMissionReadiness unanswered checks', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fails a check that has not answered after five seconds', async () => {
    const stuck: MissionReadinessCheck = {
      id: 'breakdown',
      blocksChatWhenUnanswered: true,
      run: () => new Promise(() => {}),
    };
    const answered = vi.fn();
    const report = Readiness.of([stuck, passing]).of(request);
    void report.then(answered);

    await vi.advanceTimersByTimeAsync(4999);
    expect(answered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    await expect(report).resolves.toEqual({
      ready: false,
      checks: [
        {
          id: 'breakdown',
          status: 'fail',
          detail: 'This check did not answer within 5 seconds.',
        },
        { id: 'claude', status: 'pass', detail: null },
      ],
      preparation: {
        ...idle,
        available: false,
        reason: 'The ticket breakdown check did not answer within 5 seconds.',
      },
    });
  });

  it.each<[string, MissionReadinessCheck['run']]>([
    ['errors', () => Promise.reject(new TypeError('boom'))],
    ['never answers', () => new Promise(() => {})],
  ])('keeps a chat available when a check it ignores %s', async (_, run) => {
    const ignored: MissionReadinessCheck = {
      id: 'host',
      blocksChatWhenUnanswered: false,
      run,
    };

    const report = Readiness.of([ignored, passing]).of(request);
    await vi.advanceTimersByTimeAsync(5000);

    await expect(report).resolves.toMatchObject({
      ready: false,
      preparation: idle,
    });
  });
});

describe('CheckedMissionReadiness preparation', () => {
  const blocked: MissionReadinessCheck = {
    id: 'github',
    blocksChatWhenUnanswered: true,
    run: async () => ({
      status: 'fail',
      detail: 'No identity.',
      chatBlocker: 'No identity.',
    }),
  };
  const agentless: MissionReadinessCheck = {
    id: 'bench',
    blocksChatWhenUnanswered: true,
    run: async () => ({
      status: 'pass',
      detail: null,
      chatBlocker: 'No agents.',
    }),
  };
  const planning: MissionReadinessCheck = {
    id: 'breakdown',
    blocksChatWhenUnanswered: true,
    run: async () => ({
      status: 'warn',
      detail: 'Empty.',
      preparationHelps: true,
    }),
  };

  it('gives the first blocker in check order as the reason', async () => {
    const report = await Readiness.of([planning, blocked, agentless]).of(
      request,
    );

    expect(report.preparation).toEqual({
      ...idle,
      helps: true,
      available: false,
      reason: 'No identity.',
    });
  });

  it('reports only the row of each check', async () => {
    const report = await Readiness.of([planning, agentless]).of(request);

    expect(report.checks).toStrictEqual([
      { id: 'breakdown', status: 'warn', detail: 'Empty.' },
      { id: 'bench', status: 'pass', detail: null },
    ]);
  });
});
