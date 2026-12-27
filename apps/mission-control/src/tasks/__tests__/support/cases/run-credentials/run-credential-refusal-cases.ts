import { describe, expect, it } from 'vitest';

import type {
  BenchTasksHarness,
  PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import type { CredentialRuns } from '#src/tasks/__tests__/support/run-credential-release/credential-runs.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

interface Subject {
  harness: BenchTasksHarness;
  runs: CredentialRuns;
  spare: PairedBench;
}

/** A claimed run's Claude token, to be made unusable. */
interface HeldToken {
  harness: BenchTasksHarness;
  id: string;
  ownerUserId: string;
}

type Spoil = (held: HeldToken) => Promise<void>;

/** The restriction, fence and Claude token refusals of runs with no agent. */
export class RunCredentialRefusalCases {
  static define(subject: () => Subject): void {
    RunCredentialRefusalCases.restrictsColleagues(subject);
    RunCredentialRefusalCases.fencesPersonalRuns(subject);
    RunCredentialRefusalCases.refusesUnusableTokens(subject);
  }

  /** Grace joins the workspace with a Claude token of her own. She paired none of the benches here. */
  private static async colleague(harness: BenchTasksHarness): Promise<string> {
    await harness.accounts.workspaces.addMember({
      userId: taskIds.grace,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
    await harness.world.claudeTokens.holdOwnTokens([taskIds.grace]);
    return taskIds.grace;
  }

  private static restrictsColleagues(subject: () => Subject): void {
    it.each([
      ['an agent’s task', true],
      ['a task with no agent', false],
    ])(
      'restricts %s only when its starter did not pair the bench, whoever asked',
      async (_, agent) => {
        const { harness, runs } = subject();
        const grace = await RunCredentialRefusalCases.colleague(harness);

        const own = await runs.fetch(
          await runs.claimed({ agent, authorUserId: grace }),
        );
        const theirs = await runs.fetch(
          await runs.claimed({
            agent,
            starterUserId: grace,
            authorUserId: harness.ownerUserId,
          }),
        );

        expect(own.body).toMatchObject({ restricted: false });
        expect(theirs.body).toMatchObject({ restricted: true });
      },
    );
  }

  private static fencesPersonalRuns(subject: () => Subject): void {
    it('refuses another bench, another claim and a lapsed lease of a task with no agent', async () => {
      const { runs, spare } = subject();
      const run = await runs.claimed({ agent: false });
      const lapsed = await runs.claimed({
        agent: false,
        claimedAt: new Date(Date.now() - taskLimits.leaseTtlMs - 1000),
      });

      const answers = [
        await runs.fetch({ ...run, bench: spare }),
        await runs.fetch({ ...run, claimId: crypto.randomUUID() }),
        await runs.fetch(lapsed),
      ];

      for (const answer of answers) {
        expect(answer.statusCode).toBe(409);
        expect(answer.body).toMatchObject({ code: 'TASK_LEASE_LOST' });
      }
    });
  }

  private static spoils(): [string, Spoil][] {
    return [
      [
        'a broken token',
        async ({ harness, id }) => {
          await harness.world.claudeTokens.runReports.markBroken({
            claudeTokenId: id,
            reason: 'Refused',
            at: new Date(),
            claimedAt: new Date(),
          });
        },
      ],
      [
        'a deleted token',
        async ({ harness, id, ownerUserId }) => {
          await harness.world.claudeTokens.tokens.remove({ id, ownerUserId });
        },
      ],
      [
        'someone else’s token',
        async ({ harness, id, ownerUserId }) => {
          const { tokens } = harness.world.claudeTokens;
          await tokens.remove({ id, ownerUserId });
          await tokens.create({
            id,
            ownerUserId: taskIds.ada,
            label: 'Laptop',
            sealedToken: 'sealed',
            lastFour: 'DDDD',
          });
        },
      ],
      [
        'a token that no longer opens',
        async ({ harness, id, ownerUserId }) => {
          await harness.world.claudeTokens.tokens.replaceValue({
            id,
            ownerUserId,
            sealedToken: 'no-longer-opens',
            lastFour: 'DDDD',
          });
        },
      ],
      [
        'a starter who left',
        async ({ harness, ownerUserId }) => {
          harness.accounts.workspaces.removeMember({
            userId: ownerUserId,
            workspaceId: foundingWorkspaceId,
          });
        },
      ],
    ];
  }

  private static refusesUnusableTokens(subject: () => Subject): void {
    describe('the Claude token of a task with no agent', () => {
      it.each(RunCredentialRefusalCases.spoils())(
        'answers 409 CLAUDE_TOKEN_UNAVAILABLE for %s',
        async (_, spoil) => {
          const { harness, runs } = subject();
          const ownerUserId =
            await RunCredentialRefusalCases.colleague(harness);
          const run = await runs.claimed({
            agent: false,
            starterUserId: ownerUserId,
          });
          await spoil({
            harness,
            id: run.claudeTokenId ?? '',
            ownerUserId,
          });

          const answer = await runs.fetch(run);

          expect(answer.statusCode).toBe(409);
          expect(answer.body).toMatchObject({
            code: 'CLAUDE_TOKEN_UNAVAILABLE',
          });
        },
      );
    });
  }
}
