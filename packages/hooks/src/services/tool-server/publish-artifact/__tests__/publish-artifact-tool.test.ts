import { stat } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LockReleaseFailure } from '#src/__tests__/support/lock-release-failure/lock-release-failure.js';
import { PublishArtifactFixtures } from '#src/__tests__/support/publish-artifact-fixtures/publish-artifact-fixtures.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import { FileArtifactFolder } from '#src/services/artifact-publisher/artifact-folder.js';
import { PublishArtifactReply } from '#src/services/tool-server/publish-artifact/publish-artifact-reply.js';
import { MailboxVerdictWaiter } from '#src/services/verdict-waiter/verdict-waiter.js';

const session = { startupSessionId: VerdictFiles.SESSION };

let scratch: ToolServerScratch;
let fixtures: PublishArtifactFixtures;

beforeEach(async () => {
  scratch = new ToolServerScratch();
  fixtures = new PublishArtifactFixtures({ scratch });
  await scratch.state.installBenchService();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await scratch.remove();
});

describe('PublishArtifactTool when Dash accepts the version', () => {
  it('writes the artifact for the record, reports it accepted with its page and removes the status file', async () => {
    const replying = scratch
      .publishTool({ ...session, waitLimitMs: 10_000 })
      .call(await fixtures.call({ agentId: 'agent-1' }), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);
    const { artifactId } = artifact.payload;
    const verdict = VerdictFiles.status({ artifactId });
    const file = await VerdictFiles.writeStatus({
      mailbox: scratch.mailbox(VerdictFiles.SESSION),
      artifactId,
      content: verdict,
    });

    expect(await replying).toEqual(
      PublishArtifactReply.decided(fixtures.contextOf(artifact), {
        status: 'accepted',
        file,
        verdict: verdict.payload,
      }),
    );
    expect(artifact.payload).toEqual({
      sessionId: VerdictFiles.SESSION,
      agentId: 'agent-1',
      artifactId,
      version: 1,
      title: 'Layout',
      kind: 'html',
      widths: ['compact'],
      variants: [
        {
          key: 'A',
          label: 'Layout',
          content: artifact.payload.variants[0]?.content,
        },
      ],
    });
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('PublishArtifactTool when Dash refuses the version', () => {
  it('returns the reasons, says the comments may already be marked, and removes the status file', async () => {
    const replying = scratch
      .publishTool({ ...session, waitLimitMs: 10_000 })
      .call(
        await fixtures.call({ addresses: [VerdictFiles.ARTIFACT] }),
        undefined,
      );
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);
    const { artifactId } = artifact.payload;
    const verdict = VerdictFiles.status({
      artifactId,
      state: 'rejected',
      url: undefined,
      problems: [{ code: 'overflow', message: 'Too wide.' }],
    });
    const file = await VerdictFiles.writeStatus({
      mailbox: scratch.mailbox(VerdictFiles.SESSION),
      artifactId,
      content: verdict,
    });

    expect(await replying).toEqual(
      PublishArtifactReply.decided(
        fixtures.contextOf(artifact, { hadAddresses: true }),
        { status: 'rejected', file, verdict: verdict.payload },
      ),
    );
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('reports a refusal record as rejected and leaves the record in place', async () => {
    const replying = scratch
      .publishTool({ ...session, waitLimitMs: 10_000 })
      .call(await fixtures.call(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);
    const { artifactId } = artifact.payload;
    const file = await VerdictFiles.writeRefusal({
      mailbox: scratch.mailbox(VerdictFiles.SESSION),
      artifactId,
      content: VerdictFiles.refusal({ artifactId }),
    });

    expect(await replying).toEqual(
      PublishArtifactReply.decided(fixtures.contextOf(artifact), {
        status: 'refused',
        file,
        reason: 'invalid',
        issues: [{ path: 'variants.0', message: 'The page is not valid.' }],
      }),
    );
    expect((await stat(file)).isFile()).toBe(true);
  });
});

describe('PublishArtifactTool when there is no verdict', () => {
  it('reports the version as queued after the limit, and leaves a file that is not its verdict', async () => {
    const replying = scratch
      .publishTool({ ...session, waitLimitMs: 100 })
      .call(await fixtures.call(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);
    const { artifactId } = artifact.payload;
    const otherVersion = await VerdictFiles.writeStatus({
      mailbox: scratch.mailbox(VerdictFiles.SESSION),
      artifactId,
      content: VerdictFiles.status({ artifactId, artifactVersion: 2 }),
    });

    expect(await replying).toEqual(
      PublishArtifactReply.queued(fixtures.contextOf(artifact), {
        kind: 'no-verdict',
        limitMs: 100,
        leftOutbox: false,
        unusableFiles: [otherVersion],
        verdictFiles: fixtures.verdictFilesOf(artifact),
      }),
    );
    expect((await stat(otherVersion)).isFile()).toBe(true);
  });

  it('says at once that nothing will deliver it when no bench daemon or relay is set up', async () => {
    await scratch.state.uninstallBenchService();

    const reply = await scratch
      .publishTool({ ...session, waitLimitMs: 60_000 })
      .call(await fixtures.call(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);

    expect(reply).toEqual(
      PublishArtifactReply.queued(fixtures.contextOf(artifact), {
        kind: 'undelivered',
        undelivered: 'unconfigured',
      }),
    );
  });
});

describe('PublishArtifactTool after the artifact is written', () => {
  it('still reports the artifactId and version as queued when waiting fails', async () => {
    vi.spyOn(MailboxVerdictWaiter.prototype, 'wait').mockRejectedValueOnce(
      new Error('watch failed'),
    );

    const reply = await scratch
      .publishTool(session)
      .call(await fixtures.call(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);

    expect(reply).toEqual(
      PublishArtifactReply.queued(fixtures.contextOf(artifact), {
        kind: 'interrupted',
        verdictFiles: fixtures.verdictFilesOf(artifact),
      }),
    );
    expect(await scratch.state.log()).toMatch(
      /publish_artifact pid=\d+ Error: watch failed/,
    );
  });

  it('still reports it as queued, and says so, when the record of its version cannot be saved', async () => {
    vi.spyOn(
      FileArtifactFolder.prototype,
      'recordPublished',
    ).mockRejectedValueOnce(new Error('disk full'));

    const reply = await scratch
      .publishTool({ ...session, waitLimitMs: 0 })
      .call(await fixtures.call(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);

    expect(reply).toEqual(
      PublishArtifactReply.queued(
        fixtures.contextOf(artifact, { recordSaved: false }),
        {
          kind: 'no-verdict',
          limitMs: 0,
          leftOutbox: false,
          unusableFiles: [],
          verdictFiles: fixtures.verdictFilesOf(artifact),
        },
      ),
    );
  });
});

describe('PublishArtifactTool when the lock of a revision cannot be released', () => {
  it('still reports a revision as queued, with its artifactId and version, when its lock cannot be released', async () => {
    await scratch
      .publishTool({ ...session, waitLimitMs: 0 })
      .call(await fixtures.call(), undefined);
    const { artifactId } = (await scratch.untilArtifact(VerdictFiles.SESSION))
      .payload;
    LockReleaseFailure.install();

    const reply = await scratch
      .publishTool({ ...session, waitLimitMs: 0 })
      .call({ ...(await fixtures.call()), artifactId }, undefined);

    expect(reply).toMatchObject({
      structuredContent: { artifactId, version: 2, status: 'queued' },
    });
    expect(await scratch.outboxFiles(VerdictFiles.SESSION)).toHaveLength(2);
  });

  it('still reports a revision as queued, and says its record was not saved, when the record and the lock release both fail', async () => {
    await scratch
      .publishTool({ ...session, waitLimitMs: 0 })
      .call(await fixtures.call(), undefined);
    const { artifactId } = (await scratch.untilArtifact(VerdictFiles.SESSION))
      .payload;
    vi.spyOn(
      FileArtifactFolder.prototype,
      'recordPublished',
    ).mockRejectedValueOnce(new Error('disk full'));
    LockReleaseFailure.install();

    const reply = await scratch
      .publishTool({ ...session, waitLimitMs: 0 })
      .call({ ...(await fixtures.call()), artifactId }, undefined);

    expect(reply).toMatchObject({
      structuredContent: { artifactId, version: 2, status: 'queued' },
      content: [
        {
          text: expect.stringContaining(
            'This machine could not save the record of this version',
          ),
        },
      ],
    });
    expect(await scratch.outboxFiles(VerdictFiles.SESSION)).toHaveLength(2);
  });
});

describe('PublishArtifactTool when the relay is misconfigured or the call is cancelled', () => {
  it('logs a relay configuration error as mcp-relay', async () => {
    await scratch
      .publishTool({
        ...session,
        waitLimitMs: 0,
        environment: {
          DASH_API_URL: 'http://127.0.0.1:9',
          DASH_API_KEY: 'not-a-dash-key',
          DASH_REPORTER_NAME: 'test-reporter',
        },
      })
      .call(await fixtures.call(), undefined);

    expect(await scratch.state.log()).toMatch(
      /mcp-relay pid=\d+ RelayConfigInvalidError/,
    );
  });

  it('stops waiting when the call is cancelled, and says the version is queued', async () => {
    const controller = new AbortController();
    const replying = scratch
      .publishTool({ ...session, waitLimitMs: 60_000 })
      .call(await fixtures.call(), controller.signal);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);

    controller.abort();

    expect(await replying).toEqual(
      PublishArtifactReply.queued(fixtures.contextOf(artifact), {
        kind: 'interrupted',
        verdictFiles: fixtures.verdictFilesOf(artifact),
      }),
    );
  });
});
