import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FakeHttpServer,
  type FakeAnswer,
} from '#src/serving/__tests__/support/fake-http-server.ts';
import { ServingFixtures } from '#src/serving/__tests__/support/serving-harness.ts';
import { ArtifactUnavailableError } from '#src/serving/errors.ts';
import { MissionControlArtifactVersions } from '#src/serving/services/artifact-versions/mission-control-artifact-versions.ts';

const metadata = {
  versionId: ServingFixtures.VERSION_ID,
  kind: 'html',
  variants: [
    {
      key: 'a',
      mediaType: 'text/html',
      sha256: 'd'.repeat(64),
      bytes: 10,
      objectKey: 'owner/html',
    },
  ],
};

const found: FakeAnswer = {
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(metadata),
};

let missionControl: FakeHttpServer;
let versions: MissionControlArtifactVersions;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  missionControl = await FakeHttpServer.start();
  missionControl.answerWith(() => found);
  versions = new MissionControlArtifactVersions({
    baseUrl: `${missionControl.url}/mc/`,
    apiKey: 'origin-key',
  });
});

afterEach(async () => {
  await missionControl.stop();
  vi.useRealTimers();
});

describe('MissionControlArtifactVersions', () => {
  it('asks Mission Control with the origin’s key and answers what it says', async () => {
    const version = await versions.find({
      versionId: ServingFixtures.VERSION_ID,
    });

    expect(version).toEqual(metadata);
    expect(missionControl.seen).toMatchObject([
      {
        method: 'GET',
        url: `/mc/api/artifact-origin/versions/${ServingFixtures.VERSION_ID}`,
        headers: { authorization: 'Bearer origin-key' },
      },
    ]);
  });

  it('asks again only once a minute has passed', async () => {
    const ask = () => versions.find({ versionId: ServingFixtures.VERSION_ID });

    await ask();
    vi.advanceTimersByTime(59_000);
    await ask();
    vi.advanceTimersByTime(2000);
    await ask();

    expect(missionControl.seen).toHaveLength(2);
  });

  it('answers null for a version Mission Control does not serve, and checks again soon', async () => {
    missionControl.answerWith(() => ({ status: 404 }));
    const ask = () => versions.find({ versionId: ServingFixtures.VERSION_ID });

    const first = await ask();
    missionControl.answerWith(() => found);
    vi.advanceTimersByTime(11_000);
    const later = await ask();

    expect(first).toBeNull();
    expect(later).toEqual(metadata);
  });

  it.each([
    ['refuses the key', { status: 401 }],
    ['fails', { status: 500 }],
    ['answers something else', { status: 200, body: '{"nope":true}' }],
    ['answers no JSON', { status: 200, body: 'ok' }],
  ] satisfies [string, FakeAnswer][])(
    'cannot say anything when Mission Control %s',
    async (_name, answer) => {
      missionControl.answerWith(() => answer);

      await expect(
        versions.find({ versionId: ServingFixtures.VERSION_ID }),
      ).rejects.toBeInstanceOf(ArtifactUnavailableError);
    },
  );

  it('cannot say anything when Mission Control is unreachable', async () => {
    await missionControl.stop();

    await expect(
      versions.find({ versionId: ServingFixtures.VERSION_ID }),
    ).rejects.toBeInstanceOf(ArtifactUnavailableError);
    missionControl = await FakeHttpServer.start();
  });
});
