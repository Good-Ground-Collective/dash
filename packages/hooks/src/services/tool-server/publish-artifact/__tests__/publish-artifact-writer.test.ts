import { tmpdir } from 'node:os';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LockReleaseFailure } from '#src/__tests__/support/lock-release-failure/lock-release-failure.js';
import { OutsideFoldersRefusal } from '#src/__tests__/support/outside-folders-refusal/outside-folders-refusal.js';
import { PublishArtifactFixtures } from '#src/__tests__/support/publish-artifact-fixtures/publish-artifact-fixtures.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import { FileArtifactFolder } from '#src/services/artifact-publisher/artifact-folder.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { AgentLinkFiller } from '#src/services/tool-server/agent-link-filler.js';
import { ArtifactSourceFolders } from '#src/services/tool-server/publish-artifact/artifact-source-folders.js';
import { publishArtifactCallSchema } from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import { PublishArtifactWriter } from '#src/services/tool-server/publish-artifact/publish-artifact-writer.js';
import { ToolReplies } from '#src/services/tool-server/tool-replies.js';

let scratch: ToolServerScratch;
let fixtures: PublishArtifactFixtures;
let writer: PublishArtifactWriter;

beforeEach(() => {
  scratch = new ToolServerScratch();
  fixtures = new PublishArtifactFixtures({ scratch });
  writer = new PublishArtifactWriter({
    folders: new ArtifactSourceFolders({
      homeFolder: '/nowhere/home',
      temporaryFolders: [tmpdir()],
    }),
    links: new AgentLinkFiller({
      missions: new FileMissionScopeStore({ config: scratch.state.config }),
      log: scratch.log,
    }),
    log: scratch.log,
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await scratch.remove();
});

class Writing {
  static async write(extra: { artifactId?: string } = {}) {
    return writer.write({
      call: publishArtifactCallSchema.parse({
        ...(await fixtures.call()),
        ...extra,
      }),
      mailbox: scratch.mailbox(VerdictFiles.SESSION),
      sessionId: VerdictFiles.SESSION,
    });
  }

  static async publishFirst(): Promise<string> {
    const written = await Writing.write();

    if (!('published' in written)) {
      throw new Error('the first version was not published');
    }
    return written.published.artifactId;
  }
}

describe('PublishArtifactWriter writing an artifact', () => {
  it('returns what was published, with its record saved', async () => {
    const written = await Writing.write();
    const artifact = await scratch.untilArtifact(VerdictFiles.SESSION);

    expect(written).toEqual({
      published: fixtures.contextOf(artifact).published,
      recordSaved: true,
    });
  });
});

describe('PublishArtifactWriter when the lock of a revision cannot be released', () => {
  it('returns the new version with its record saved, and logs why', async () => {
    const artifactId = await Writing.publishFirst();
    LockReleaseFailure.install();

    const written = await Writing.write({ artifactId });

    expect(written).toMatchObject({
      published: { artifactId, version: 2 },
      recordSaved: true,
    });
    expect(await scratch.outboxFiles(VerdictFiles.SESSION)).toHaveLength(2);
    expect(await scratch.state.log()).toMatch(
      /publish_artifact pid=\d+ ArtifactLockReleaseError: Version 2 of artifact \S+ was published, but its revision lock could not be released/,
    );
  });

  it('returns the new version with its record missing, and logs why, when the record failed too', async () => {
    const artifactId = await Writing.publishFirst();
    vi.spyOn(
      FileArtifactFolder.prototype,
      'recordPublished',
    ).mockRejectedValueOnce(new Error('disk full'));
    LockReleaseFailure.install();

    const written = await Writing.write({ artifactId });

    expect(written).toMatchObject({
      published: { artifactId, version: 2 },
      recordSaved: false,
    });
    expect(await scratch.state.log()).toMatch(
      /publish_artifact pid=\d+ ArtifactRecordError: Version 2 of artifact \S+ was published, but its record could not be saved/,
    );
  });
});

describe('PublishArtifactWriter when the artifact it revises disappears after the check', () => {
  it('refuses with the words of the tool, which name no command line option', async () => {
    const artifactId = await Writing.publishFirst();
    vi.spyOn(
      FileArtifactFolder.prototype,
      'lastPublished',
    ).mockResolvedValueOnce(undefined);

    const written = await Writing.write({ artifactId });

    expect(written).toEqual({
      refusal: ToolReplies.refusal({
        tool: 'publish_artifact',
        problems: [
          {
            path: 'artifactId',
            message: `This session has not published artifact ${artifactId}, and only the session that published an artifact can revise it. Leave artifactId out to publish a new artifact.`,
          },
        ],
      }),
    });
  });
});

describe('PublishArtifactWriter when the file is outside the folders it may publish from', () => {
  it('refuses with the reason, writes nothing and leaves the outbox without a single name', async () => {
    const outsideWriter = new PublishArtifactWriter({
      folders: new ArtifactSourceFolders({
        homeFolder: '/nowhere/home',
        temporaryFolders: ['/nowhere/temporary'],
      }),
      links: new AgentLinkFiller({
        missions: new FileMissionScopeStore({ config: scratch.state.config }),
        log: scratch.log,
      }),
      log: scratch.log,
    });
    const call = publishArtifactCallSchema.parse(await fixtures.call());

    const written = await outsideWriter.write({
      call,
      mailbox: scratch.mailbox(VerdictFiles.SESSION),
      sessionId: VerdictFiles.SESSION,
    });

    expect(written).toEqual({
      refusal: ToolReplies.refusal({
        tool: 'publish_artifact',
        problems: [
          {
            path: '',
            message: OutsideFoldersRefusal.message({
              given: call.path ?? '',
              allowed: 'none',
            }),
          },
        ],
      }),
    });
    expect(await scratch.outboxNames(VerdictFiles.SESSION)).toEqual([]);
  });
});
