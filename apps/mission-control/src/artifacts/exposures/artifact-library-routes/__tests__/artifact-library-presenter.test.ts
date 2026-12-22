import { afterEach, beforeEach, expect, it } from 'vitest';

import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import { ArtifactLibraryHarness } from '#src/artifacts/exposures/artifact-library-routes/__tests__/support/artifact-library-harness.ts';

const first = ArtifactFixtures.ARTIFACT_ID;
const second = ArtifactFixtures.OTHER_ARTIFACT_ID;

let served: ArtifactLibraryHarness;

beforeEach(async () => {
  served = await ArtifactLibraryHarness.start();
});

afterEach(async () => {
  await served.stop();
});

it('GET /api/artifacts names the agent and the ticket of the newest accepted version, and leaves the ticket out when it names none', async () => {
  await served.accept({
    n: 1,
    artifactId: first,
    links: { ticket: 'acme/app#12' },
    at: new Date('2026-03-01'),
  });
  await served.accept({
    n: 2,
    artifactId: second,
    at: new Date('2026-03-02'),
  });

  const response = await served.get('/api/artifacts');

  expect(response.body).toEqual({
    artifacts: [
      expect.not.objectContaining({ ticket: expect.anything() }),
      expect.objectContaining({ artifactId: first, ticket: 'acme/app#12' }),
    ],
    next: null,
  });
  expect(response.body).toMatchObject({
    artifacts: [{ agent: 'Agent one' }, { agent: 'Agent one' }],
  });
});
