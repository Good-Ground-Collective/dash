import { stat } from 'node:fs/promises';

import type { AgentArtifact } from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import { FileArtifactFolder } from '#src/services/artifact-publisher/artifact-folder.js';
import {
  PublishArtifactReply,
  type PublishArtifactReplyContext,
} from '#src/services/tool-server/publish-artifact/publish-artifact-reply.js';
import { MailboxVerdictWaiter } from '#src/services/verdict-waiter/verdict-waiter.js';

const session = { startupSessionId: VerdictFiles.SESSION };

const call = { title: 'Layout', kind: 'html', widths: ['compact'] };

let scratch: ToolServerScratch;

beforeEach(async () => {
  scratch = new ToolServerScratch();
  await scratch.state.installBenchService();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await scratch.remove();
});

class Calls {
  static async publishing(
    extra: { agentId?: string; addresses?: string[] } = {},
  ) {
    return { ...call, path: await scratch.page('a.html'), ...extra };
  }
}

class Replies {
  static contextOf(
    artifact: AgentArtifact,
    overrides: Partial<PublishArtifactReplyContext> = {},
  ): PublishArtifactReplyContext {
    return {
      published: {
        artifactId: artifact.payload.artifactId,
        version: artifact.payload.version,
        envelopeId: artifact.id,
        variants: artifact.payload.variants.map(({ key, content }) => ({
          key,
          sha256: content.sha256,
        })),
      },
      audience: undefined,
      hadAddresses: false,
      recordSaved: true,
      ...overrides,
    };
  }

  static verdictFilesOf(artifact: AgentArtifact) {
    const mailbox = scratch.mailbox(VerdictFiles.SESSION);
    const { artifactId, version } = artifact.payload;

    return {
      statusFile: mailbox.statusFile(artifactId, version),
      refusalFile: mailbox.refusedArtifactFile(artifactId, version),
    };
  }
}

describe('PublishArtifactTool when Dash accepts the version', () => {
  it('writes the artifact for the record, reports it accepted with its page and removes the status file', async () => {
    const replying = scratch
      .publishTool({ ...session, waitLimitMs: 10_000 })
      .call(await Calls.publishing({ agentId: 'agent-1' }), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);
    const { artifactId } = artifact.payload;
    const verdict = VerdictFiles.status({ artifactId });
    const file = await VerdictFiles.writeStatus({
      mailbox: scratch.mailbox(VerdictFiles.SESSION),
      artifactId,
      content: verdict,
    });

    expect(await replying).toEqual(
      PublishArtifactReply.decided(Replies.contextOf(artifact), {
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
  it('returns the reasons, says the comments stay answered, and removes the status file', async () => {
    const replying = scratch
      .publishTool({ ...session, waitLimitMs: 10_000 })
      .call(
        await Calls.publishing({ addresses: [VerdictFiles.ARTIFACT] }),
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
        Replies.contextOf(artifact, { hadAddresses: true }),
        { status: 'rejected', file, verdict: verdict.payload },
      ),
    );
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('reports a refusal record as rejected and leaves the record in place', async () => {
    const replying = scratch
      .publishTool({ ...session, waitLimitMs: 10_000 })
      .call(await Calls.publishing(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);
    const { artifactId } = artifact.payload;
    const file = await VerdictFiles.writeRefusal({
      mailbox: scratch.mailbox(VerdictFiles.SESSION),
      artifactId,
      content: VerdictFiles.refusal({ artifactId }),
    });

    expect(await replying).toEqual(
      PublishArtifactReply.decided(Replies.contextOf(artifact), {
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
      .call(await Calls.publishing(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);
    const { artifactId } = artifact.payload;
    const otherVersion = await VerdictFiles.writeStatus({
      mailbox: scratch.mailbox(VerdictFiles.SESSION),
      artifactId,
      content: VerdictFiles.status({ artifactId, artifactVersion: 2 }),
    });

    expect(await replying).toEqual(
      PublishArtifactReply.queued(Replies.contextOf(artifact), {
        kind: 'no-verdict',
        limitMs: 100,
        leftOutbox: false,
        unusableFiles: [otherVersion],
        verdictFiles: Replies.verdictFilesOf(artifact),
      }),
    );
    expect((await stat(otherVersion)).isFile()).toBe(true);
  });

  it('says at once that nothing will deliver it when no bench daemon or relay is set up', async () => {
    await scratch.state.uninstallBenchService();

    const reply = await scratch
      .publishTool({ ...session, waitLimitMs: 60_000 })
      .call(await Calls.publishing(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);

    expect(reply).toEqual(
      PublishArtifactReply.queued(Replies.contextOf(artifact), {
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
      .call(await Calls.publishing(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);

    expect(reply).toEqual(
      PublishArtifactReply.queued(Replies.contextOf(artifact), {
        kind: 'interrupted',
        verdictFiles: Replies.verdictFilesOf(artifact),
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
      .call(await Calls.publishing(), undefined);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);

    expect(reply).toEqual(
      PublishArtifactReply.queued(
        Replies.contextOf(artifact, { recordSaved: false }),
        {
          kind: 'no-verdict',
          limitMs: 0,
          leftOutbox: false,
          unusableFiles: [],
          verdictFiles: Replies.verdictFilesOf(artifact),
        },
      ),
    );
  });

  it('stops waiting when the call is cancelled, and says the version is queued', async () => {
    const controller = new AbortController();
    const replying = scratch
      .publishTool({ ...session, waitLimitMs: 60_000 })
      .call(await Calls.publishing(), controller.signal);
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);

    controller.abort();

    expect(await replying).toEqual(
      PublishArtifactReply.queued(Replies.contextOf(artifact), {
        kind: 'interrupted',
        verdictFiles: Replies.verdictFilesOf(artifact),
      }),
    );
  });
});
