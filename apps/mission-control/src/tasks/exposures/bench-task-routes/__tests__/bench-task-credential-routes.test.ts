import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { PersonalRunCredentialCases } from '#src/tasks/__tests__/support/cases/run-credentials/personal-run-credential-cases.ts';
import { PreparationRunCredentialCases } from '#src/tasks/__tests__/support/cases/run-credentials/preparation-run-credential-cases.ts';
import { RunCredentialRefusalCases } from '#src/tasks/__tests__/support/cases/run-credentials/run-credential-refusal-cases.ts';
import { CredentialRuns } from '#src/tasks/__tests__/support/run-credential-release/credential-runs.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';

let harness: BenchTasksHarness;
let desk: PairedBench;
let spare: PairedBench;
let runs: CredentialRuns;

beforeEach(async () => {
  harness = await BenchTasksHarness.start();
  desk = await harness.pair({ name: 'desk', tasks: true });
  spare = await harness.pair({ name: 'spare', tasks: true });
  runs = new CredentialRuns({ harness, bench: desk });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await harness.stop();
});

describe('POST …/run-credentials', () => {
  it('answers the run’s credentials, uncached and without the App private key', async () => {
    const run = await runs.claimed();

    const answer = await runs.fetch(run);

    expect(answer.statusCode).toBe(200);
    expect(answer.cacheControl).toBe('private, no-store');
    expect(answer.body).toEqual({
      work: 'agent',
      restricted: false,
      github: {
        token: 'ghs_1',
        expiresAt: '2030-01-01T01:00:00Z',
        slug: 'acme-agent',
        botLogin: 'acme-agent[bot]',
      },
      claude: {
        tokenId: run.claudeTokenId,
        token: 'sk-ant-oat01-test-lent-value-CCCC',
      },
      name: expect.stringMatching(/^Agent /u),
      persona: 'Answer briefly.',
      plugins: ['flight-rules'],
    });
    expect(answer.text).not.toContain('PRIVATE KEY');
    expect(answer.text).not.toContain(
      harness.agentRuns.privateKey.split('\n')[1],
    );
  });

  it('answers a usable GitHub token when called again', async () => {
    const run = await runs.claimed();

    await runs.fetch(run);
    const again = await runs.fetch(run);

    expect(again.statusCode).toBe(200);
    expect(again.body).toMatchObject({
      github: { token: expect.stringMatching(/^ghs_/u) },
    });
  });

  it('answers a null GitHub token for an agent with no identity', async () => {
    const run = await runs.claimed({ identity: false });

    const answer = await runs.fetch(run);

    expect(answer.body).toMatchObject({ github: null });
  });
});

describe('POST …/run-credentials fence', () => {
  it('answers 409 TASK_LEASE_LOST to another bench and to another claim', async () => {
    const run = await runs.claimed();

    const answers = [
      await runs.fetch({ ...run, bench: spare }),
      await runs.fetch({ ...run, claimId: crypto.randomUUID() }),
    ];

    for (const answer of answers) {
      expect(answer.statusCode).toBe(409);
      expect(answer.body).toMatchObject({ code: 'TASK_LEASE_LOST' });
    }
  });

  it('answers 409 TASK_LEASE_LOST once the lease has expired', async () => {
    const run = await runs.claimed({
      claimedAt: new Date(Date.now() - taskLimits.leaseTtlMs - 1000),
    });

    const answer = await runs.fetch(run);

    expect(answer.statusCode).toBe(409);
    expect(answer.body).toMatchObject({ code: 'TASK_LEASE_LOST' });
  });

  it('refuses another bench’s key in the path with 403', async () => {
    const run = await runs.claimed();

    const answer = await runs.fetch({
      ...run,
      bench: spare,
      benchId: desk.principalId,
    });

    expect(answer.statusCode).toBe(403);
  });

  it('refuses a key without bench:tasks with 403', async () => {
    const run = await runs.claimed();
    const plain = await harness.pair({ name: 'plain', tasks: false });

    const answer = await runs.fetch({ ...run, bench: plain });

    expect(answer.statusCode).toBe(403);
  });
});

describe('POST …/run-credentials of a revoked run', () => {
  it('answers 409 CREDENTIALS_REVOKED, with no secrets, once the run’s credentials were revoked', async () => {
    const run = await runs.claimed({ agent: false });
    await harness.world.revokeRunsOf({
      userId: harness.ownerUserId,
      now: new Date(),
    });

    const answer = await runs.fetch(run);

    expect(answer.statusCode).toBe(409);
    expect(answer.body).toEqual({
      statusCode: 409,
      error: 'Conflict',
      code: 'CREDENTIALS_REVOKED',
      message: 'A credential this run draws on was revoked.',
    });
  });

  it('answers 409 CREDENTIALS_REVOKED once the run’s token is no longer lent to its agent', async () => {
    const run = await runs.claimed();
    harness.world.lentStore.lent.takeBack(run.claudeTokenId ?? '');

    const answer = await runs.fetch(run);

    expect(answer.statusCode).toBe(409);
    expect(answer.body).toMatchObject({ code: 'CREDENTIALS_REVOKED' });
  });
});

describe('POST …/run-credentials refusals', () => {
  it('answers 409 AGENT_IDENTITY_BROKEN when GitHub refuses the App', async () => {
    const run = await runs.claimed();
    harness.agentRuns.github.failure = StubGithubAppMinting.answering(401);

    const answer = await runs.fetch(run);

    expect(answer.statusCode).toBe(409);
    expect(answer.body).toMatchObject({ code: 'AGENT_IDENTITY_BROKEN' });
  });

  it('answers 409 AGENT_IDENTITY_BROKEN for a suspended installation', async () => {
    const run = await runs.claimed();
    harness.agentRuns.github.failure = StubGithubAppMinting.suspended();

    const answer = await runs.fetch(run);

    expect(answer.statusCode).toBe(409);
    expect(answer.body).toMatchObject({ code: 'AGENT_IDENTITY_BROKEN' });
  });

  it('answers a rate-limit 403 as retryable, and succeeds once it passes', async () => {
    const run = await runs.claimed();
    harness.agentRuns.github.failure = StubGithubAppMinting.rateLimited();

    const limited = await runs.fetch(run);
    harness.agentRuns.github.failure = null;
    const retried = await runs.fetch(run);

    expect(limited.statusCode).toBe(502);
    expect(limited.body).toMatchObject({
      code: 'GITHUB_UNREACHABLE',
      message: 'GitHub could not be reached. Try again.',
    });
    expect(retried.statusCode).toBe(200);
  });

  it('answers 409 CLAUDE_TOKEN_UNAVAILABLE for a broken Claude token', async () => {
    const run = await runs.claimed();
    await harness.agentRuns.claudeTokens.runReports.markBroken({
      claudeTokenId: run.claudeTokenId ?? '',
      reason: 'Refused',
      at: new Date(),
      claimedAt: new Date(),
    });

    const answer = await runs.fetch(run);

    expect(answer.statusCode).toBe(409);
    expect(answer.body).toMatchObject({ code: 'CLAUDE_TOKEN_UNAVAILABLE' });
  });
});

PersonalRunCredentialCases.define(() => ({ harness, runs }));
PreparationRunCredentialCases.define(() => ({ harness, runs }));
RunCredentialRefusalCases.define(() => ({ harness, runs, spare }));
