import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import {
  artifactContentMaxBytes,
  artifactUploadHeadroomBytes,
} from '#src/artifacts/contracts/artifact-uploads.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { ArtifactRequests } from '#src/questions/__tests__/support/artifacts/artifact-requests.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;
let requests: ArtifactRequests;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  requests = new ArtifactRequests({ served });
});

afterEach(async () => {
  await served.stop();
});

const page = ArtifactMailboxFixtures.page();
const sha = ArtifactMailboxFixtures.sha256(page);
const readOnly: NewServiceAccount = {
  kind: 'bench',
  name: 'Telemetry Mac',
  benchId: 'telemetry-mac',
  description: 'Reports usage only',
  scopes: ['telemetry:write'],
};

describe('PUT /api/agents/:reporterName/artifacts/:sha256 access', () => {
  it('refuses a request without a key', async () => {
    const response = await requests.put({ body: page, authorization: '' });

    expect(response.statusCode).toBe(401);
    expect(served.store.objects.size).toBe(0);
  });

  it('refuses a key without the heartbeat:write scope', async () => {
    const response = await requests.put({
      body: page,
      authorization: await served.authorizationFor(readOnly),
    });

    expect(response.statusCode).toBe(403);
    expect(served.store.objects.size).toBe(0);
  });

  it('refuses an agent key uploading as another name', async () => {
    const response = await requests.put({
      body: page,
      authorization: await served.authorizationFor(agent),
      reporterName: 'someone-else',
    });

    expect(response.statusCode).toBe(403);
    expect(served.store.objects.size).toBe(0);
  });

  it('refuses a body that is not application/octet-stream', async () => {
    const response = await requests.put({
      body: page,
      contentType: 'application/json',
    });

    expect(response.statusCode).toBe(415);
  });
});

describe('PUT /api/agents/:reporterName/artifacts/:sha256 storing', () => {
  const key = () =>
    ArtifactObjectKeys.of({
      principalId: served.benchPrincipal(),
      sha256: sha,
    });

  it('stores new content under the caller’s principal and answers 201', async () => {
    const response = await requests.put({ body: page });

    expect(response.statusCode).toBe(201);
    expect(JSON.parse(response.body)).toEqual({
      sha256: sha,
      bytes: page.byteLength,
    });
    expect(served.store.objects.get(key())?.contentType).toBe('text/html');
    expect(Buffer.from(served.store.objects.get(key())?.bytes ?? [])).toEqual(
      page,
    );
    expect(
      await served.artifactWorld.objects.has({
        principalId: served.benchPrincipal(),
        sha256: sha,
      }),
    ).toBe(true);
  });

  it('answers 200 to content already held and writes nothing again', async () => {
    await requests.put({ body: page });
    served.store.objects.delete(key());

    const response = await requests.put({ body: page });

    expect(response.statusCode).toBe(200);
    expect(served.store.objects.size).toBe(0);
  });

  it.each(['text/markdown', 'text/vnd.mermaid'])(
    'takes %s content of exactly 2 MiB',
    async (mediaType) => {
      const body = Buffer.alloc(artifactContentMaxBytes, 'x');

      const response = await requests.put({ body, mediaType });

      expect(response.statusCode).toBe(201);
    },
  );
});

describe('PUT /api/agents/:reporterName/artifacts/:sha256 refusals', () => {
  it('answers 422 hash-mismatch to content that does not hash to the path', async () => {
    const response = await requests.put({ body: page, sha256: 'f'.repeat(64) });

    expect(response.statusCode).toBe(422);
    expect(JSON.parse(response.body)).toMatchObject({ issue: 'hash-mismatch' });
    expect(served.store.objects.size).toBe(0);
  });

  it.each([
    ['one Dash does not know', 'text/plain'],
    ['none', null],
  ])('answers 422 unsupported-media-type to %s', async (_name, mediaType) => {
    const response = await requests.put({ body: page, mediaType });

    expect(response.statusCode).toBe(422);
    expect(JSON.parse(response.body)).toMatchObject({
      issue: 'unsupported-media-type',
    });
    expect(served.store.objects.size).toBe(0);
  });

  it.each(['text/markdown', 'text/vnd.mermaid'])(
    'answers 422 too-large to %s content over 2 MiB that is within the headroom',
    async (mediaType) => {
      const body = Buffer.alloc(artifactContentMaxBytes + 1, 'x');

      const response = await requests.put({ body, mediaType });

      expect(response.statusCode).toBe(422);
      expect(JSON.parse(response.body)).toMatchObject({ issue: 'too-large' });
      expect(served.store.objects.size).toBe(0);
    },
  );

  it('answers 413 to a body beyond the headroom', async () => {
    const body = Buffer.alloc(
      artifactContentMaxBytes + artifactUploadHeadroomBytes + 1,
      'x',
    );

    const response = await requests.put({ body, mediaType: 'text/markdown' });

    expect(response.statusCode).toBe(413);
  });
});

describe('HEAD /api/agents/:reporterName/artifacts/:sha256', () => {
  it('answers 404 to content Dash lacks and 200 once it has it', async () => {
    const before = await requests.head({ sha256: sha });
    await requests.put({ body: page });
    const after = await requests.head({ sha256: sha });

    expect(before.statusCode).toBe(404);
    expect(after.statusCode).toBe(200);
  });

  it('keeps each principal’s content to itself', async () => {
    await requests.put({ body: page });

    const theirs = await requests.head({
      sha256: sha,
      authorization: await served.authorizationFor(agent),
      reporterName: 'ci-reviewer',
    });

    expect(theirs.statusCode).toBe(404);
  });

  it('refuses a request without a key', async () => {
    const response = await requests.head({ sha256: sha, authorization: '' });

    expect(response.statusCode).toBe(401);
  });

  it('refuses an agent key asking as another name', async () => {
    const response = await requests.head({
      sha256: sha,
      authorization: await served.authorizationFor(agent),
      reporterName: 'someone-else',
    });

    expect(response.statusCode).toBe(403);
  });
});
