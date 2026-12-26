import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import { PublishingArtifacts } from '#src/artifacts/services/publishing-artifacts/publishing-artifacts.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

const { ARTIFACT_ID: artifactId, envelope, version } = ArtifactFixtures;

let published: LiveEvent[];
let artifacts: PublishingArtifacts;

beforeEach(() => {
  published = [];
  const liveEvents = new InProcessLiveEvents();
  liveEvents.subscribe((event) => published.push(event));
  artifacts = new PublishingArtifacts({
    artifacts: new InMemoryArtifacts(),
    liveEvents,
  });
});

const workspaceAudience = {
  kind: 'workspace',
  workspaceId: foundingWorkspaceId,
};

describe('PublishingArtifacts recording a version', () => {
  it('tells the workspace its comments changed when the version addresses some', async () => {
    await artifacts.recordVersion(version(envelope(1)));

    await artifacts.recordVersion(
      version(envelope(2), { version: 2, addresses: [envelope(50)] }),
    );

    expect(published).toEqual([
      {
        type: 'artifact.comments-changed',
        audience: workspaceAudience,
        data: { artifactId: artifactId },
      },
    ]);
  });

  it('stays quiet for a version that addresses nothing, a repeat and a refusal', async () => {
    const addressing = version(envelope(2), {
      version: 2,
      addresses: [envelope(50)],
    });
    await artifacts.recordVersion(version(envelope(1)));
    await artifacts.recordVersion(addressing);
    published.length = 0;

    await artifacts.recordVersion(addressing);
    await artifacts.recordVersion(
      version(envelope(3), { version: 2, addresses: [envelope(51)] }),
    );
    await artifacts.recordVersion(
      version(envelope(4), {
        version: 3,
        principalId: artifactPrincipals.second,
        addresses: [envelope(52)],
      }),
    );

    expect(published).toEqual([]);
  });
});

describe('PublishingArtifacts accepting a version', () => {
  it('tells the workspace of the artifact that a version of it was accepted, once', async () => {
    const elsewhere = '00000000-0000-4000-8000-0000000000d1';
    await artifacts.recordVersion(
      version(envelope(1), { workspaceId: elsewhere }),
    );

    await artifacts.markAccepted({ versionId: envelope(1) });
    await artifacts.markAccepted({ versionId: envelope(1) });

    expect(published).toEqual([
      {
        type: 'artifact.version-accepted',
        audience: { kind: 'workspace', workspaceId: elsewhere },
        data: { artifactId },
      },
    ]);
  });

  it('stays quiet for a rejection and for a version it does not hold', async () => {
    await artifacts.recordVersion(version(envelope(1)));

    await artifacts.markRejected({ versionId: envelope(1), problems: [] });
    await artifacts.markAccepted({ versionId: envelope(1) });
    await artifacts.markAccepted({ versionId: envelope(9) });

    expect(published).toEqual([]);
  });
});
