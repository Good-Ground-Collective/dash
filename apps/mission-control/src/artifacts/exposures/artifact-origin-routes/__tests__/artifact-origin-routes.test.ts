import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import {
  ArtifactOriginHarness,
  servedVersionId,
} from '#src/artifacts/exposures/artifact-origin-routes/__tests__/support/artifact-origin-harness.ts';

let served: ArtifactOriginHarness;
let authorization: string;

beforeEach(async () => {
  served = await ArtifactOriginHarness.start();
  authorization = await served.authorizationFor(['artifact:serve']);
});

afterEach(async () => {
  await served.stop();
});

describe('GET /api/artifact-origin/versions/:versionId', () => {
  it('answers the variants with their hashes, media types and bucket object keys', async () => {
    const response = await served.version({
      versionId: servedVersionId,
      authorization,
    });

    expect(response).toEqual({
      statusCode: 200,
      body: {
        versionId: servedVersionId,
        kind: 'html',
        variants: [
          {
            key: 'a',
            mediaType: 'text/html',
            sha256: ArtifactFixtures.SHA,
            bytes: 1200,
            objectKey: `00000000-0000-4000-8000-0000000000c1/${ArtifactFixtures.SHA}`,
          },
        ],
      },
    });
  });

  it('answers 404 for a version that is not accepted or does not exist', async () => {
    const response = await served.version({
      versionId: ArtifactFixtures.envelope(99),
      authorization,
    });

    expect(response).toMatchObject({
      statusCode: 404,
      body: { code: 'ARTIFACT_VERSION_NOT_FOUND' },
    });
  });

  it('answers 401 without a key', async () => {
    const response = await served.version({ versionId: servedVersionId });

    expect(response.statusCode).toBe(401);
  });

  it('answers 403 to a key without artifact:serve', async () => {
    const heartbeat = await served.authorizationFor(['heartbeat:write']);

    const response = await served.version({
      versionId: servedVersionId,
      authorization: heartbeat,
    });

    expect(response.statusCode).toBe(403);
  });
});
