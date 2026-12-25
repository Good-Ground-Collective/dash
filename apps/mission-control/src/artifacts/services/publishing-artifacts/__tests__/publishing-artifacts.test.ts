import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { InMemoryServicePrincipalRepository } from '#src/auth/__tests__/support/in-memory-service-principals.ts';
import { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import { PublishingArtifacts } from '#src/artifacts/services/publishing-artifacts/publishing-artifacts.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

const { ARTIFACT_ID: artifactId, envelope, version } = ArtifactFixtures;

let published: LiveEvent[];
let artifacts: PublishingArtifacts;

beforeEach(async () => {
  published = [];
  const liveEvents = new InProcessLiveEvents();
  liveEvents.subscribe((event) => published.push(event));
  const principals = new InMemoryServicePrincipalRepository();
  await principals.create({
    id: artifactPrincipals.first,
    email: 'agent-one@example.com',
    name: 'Agent one',
    ownerUserId: artifactPrincipals.owner,
    workspaceId: foundingWorkspaceId,
    benchId: null,
    agentName: 'agent-one',
    description: 'The first agent',
    hue: 'blue',
    scopes: [],
  });
  artifacts = new PublishingArtifacts({
    artifacts: new InMemoryArtifacts(),
    principals,
    liveEvents,
  });
});

describe('PublishingArtifacts recording a version', () => {
  it('tells the owner their comments changed when the version addresses some', async () => {
    await artifacts.recordVersion(version(envelope(1)));

    await artifacts.recordVersion(
      version(envelope(2), { version: 2, addresses: [envelope(50)] }),
    );

    expect(published).toEqual([
      {
        type: 'artifact.comments-changed',
        audience: { kind: 'person', userId: artifactPrincipals.owner },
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
