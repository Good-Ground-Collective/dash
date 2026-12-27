import { expect, it, vi } from 'vitest';

import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import type { BenchTasksHarness } from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import type { CredentialRuns } from '#src/tasks/__tests__/support/run-credential-release/credential-runs.ts';

interface Subject {
  harness: BenchTasksHarness;
  runs: CredentialRuns;
}

const minute = 60_000;

/** What the bench holding a task with no agent is answered. */
export class PersonalRunCredentialCases {
  static define(subject: () => Subject): void {
    PersonalRunCredentialCases.answersTheStartersCredentials(subject);
    PersonalRunCredentialCases.keepsTheTokenLongEnough(subject);
    PersonalRunCredentialCases.goesOnWithoutGithub(subject);
    PersonalRunCredentialCases.retriesAGithubFailure(subject);
  }

  private static answer(claudeTokenId: string | null) {
    return {
      work: 'personal',
      restricted: false,
      claude: {
        tokenId: claudeTokenId,
        token: 'sk-ant-oat01-test-owned-value-DDDD',
      },
    };
  }

  private static linked(subject: Subject, lifetimeMs: number | null) {
    return subject.harness.github.link({
      userId: subject.harness.ownerUserId,
      lifetimeMs,
    });
  }

  private static answersTheStartersCredentials(subject: () => Subject): void {
    it('answers the starter’s Claude token and linked GitHub account, uncached', async () => {
      const { harness, runs } = subject();
      const grant = await PersonalRunCredentialCases.linked(
        subject(),
        60 * minute,
      );
      const run = await runs.claimed({ agent: false });

      const answer = await runs.fetch(run);

      expect(answer.statusCode).toBe(200);
      expect(answer.cacheControl).toBe('private, no-store');
      expect(answer.body).toEqual({
        ...PersonalRunCredentialCases.answer(run.claudeTokenId),
        github: {
          token: 'access-1',
          expiresAt: grant.accessTokenExpiresAt,
          login: 'octocat',
        },
      });
      expect(harness.github.flow.refreshed).toEqual([]);
    });
  }

  private static keepsTheTokenLongEnough(subject: () => Subject): void {
    it('refreshes a token with under 15 minutes left before answering it', async () => {
      const { harness, runs } = subject();
      await PersonalRunCredentialCases.linked(subject(), 14 * minute);

      const answer = await runs.fetch(await runs.claimed({ agent: false }));

      expect(answer.body).toMatchObject({
        github: {
          token: 'access-2',
          expiresAt: harness.github.flow.refreshedGrant.accessTokenExpiresAt,
        },
      });
      expect(harness.github.flow.refreshed).toEqual(['refresh-1']);
    });

    it('answers a token with no expiry as expiring in an hour', async () => {
      const { runs } = subject();
      vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
      await PersonalRunCredentialCases.linked(subject(), null);

      const answer = await runs.fetch(await runs.claimed({ agent: false }));

      expect(answer.body).toMatchObject({
        github: {
          token: 'access-1',
          expiresAt: new Date(Date.now() + 60 * minute).toISOString(),
        },
      });
    });
  }

  private static goesOnWithoutGithub(subject: () => Subject): void {
    it('answers a null GitHub for a starter with no linked account', async () => {
      const { runs } = subject();
      const run = await runs.claimed({ agent: false });

      const answer = await runs.fetch(run);

      expect(answer.statusCode).toBe(200);
      expect(answer.body).toEqual({
        ...PersonalRunCredentialCases.answer(run.claudeTokenId),
        github: null,
      });
    });

    it('answers a null GitHub for a starter who must authorize again', async () => {
      const { harness, runs } = subject();
      LinkedGithubAccounts.link({
        linkedAccounts: harness.github.linkedAccounts,
        userId: harness.ownerUserId,
        login: 'octocat',
      });

      const answer = await runs.fetch(await runs.claimed({ agent: false }));

      expect(answer.statusCode).toBe(200);
      expect(answer.body).toMatchObject({ github: null });
    });

    it('answers a null GitHub while GitHub is not configured', async () => {
      const { harness, runs } = subject();
      await PersonalRunCredentialCases.linked(subject(), 60 * minute);
      harness.github.configured = false;

      const answer = await runs.fetch(await runs.claimed({ agent: false }));

      expect(answer.statusCode).toBe(200);
      expect(answer.body).toMatchObject({ github: null });
    });
  }

  private static retriesAGithubFailure(subject: () => Subject): void {
    it('answers 502 without token text while GitHub fails, and succeeds once it answers', async () => {
      const { harness, runs } = subject();
      await PersonalRunCredentialCases.linked(subject(), 10 * minute);
      vi.spyOn(harness.github.flow, 'refreshGrant').mockRejectedValueOnce(
        Object.assign(new Error('Server Error'), {
          status: 503,
          request: { body: 'refresh_token=refresh-1' },
        }),
      );
      const run = await runs.claimed({ agent: false });

      const failed = await runs.fetch(run);
      const retried = await runs.fetch(run);

      expect(failed.statusCode).toBe(502);
      expect(failed.body).toMatchObject({ code: 'GITHUB_UNREACHABLE' });
      expect(failed.text).not.toMatch(/refresh-1|access-1/u);
      expect(retried.body).toMatchObject({ github: { token: 'access-2' } });
    });
  }
}
