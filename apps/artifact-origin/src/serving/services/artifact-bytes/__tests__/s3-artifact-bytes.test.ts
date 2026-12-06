import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FakeHttpServer } from '#src/serving/__tests__/support/fake-http-server.ts';
import { ArtifactUnavailableError } from '#src/serving/errors.ts';
import { S3ArtifactBytes } from '#src/serving/services/artifact-bytes/s3-artifact-bytes.ts';

const content = new Uint8Array([1, 2, 3, 4]);

let bucket: FakeHttpServer;
let bytes: S3ArtifactBytes;

beforeEach(async () => {
  bucket = await FakeHttpServer.start();
  bucket.answerWith((request) =>
    request.url === '/dash-artifacts/owner-1/abc'
      ? { status: 200, contentType: 'text/html', body: content }
      : { status: 404 },
  );
  bytes = new S3ArtifactBytes({
    endpoint: bucket.url,
    region: 'us-southeast-1',
    bucket: 'dash-artifacts',
    accessKeyId: 'read-only-key',
    secretAccessKey: 'read-only-secret',
  });
});

afterEach(async () => {
  await bucket.stop();
});

describe('S3ArtifactBytes', () => {
  it('reads an object by path with a signed GET and nothing else', async () => {
    const read = await bytes.read({ key: 'owner-1/abc' });

    expect(read).toEqual(content);
    expect(bucket.seen).toHaveLength(1);
    expect(bucket.seen[0]).toMatchObject({
      method: 'GET',
      url: '/dash-artifacts/owner-1/abc',
    });
    expect(bucket.seen[0]?.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=read-only-key\/\d{8}\/us-southeast-1\/s3\/aws4_request/u,
    );
  });

  it('streams an object with its length', async () => {
    const stream = await bytes.stream({ key: 'owner-1/abc' });

    const received = new Uint8Array(
      await new Response(stream?.body).arrayBuffer(),
    );
    expect(received).toEqual(content);
    expect(stream?.contentLength).toBe(4);
  });

  it('answers null for a key with no object', async () => {
    expect(await bytes.read({ key: 'owner-1/missing' })).toBeNull();
    expect(await bytes.stream({ key: 'owner-1/missing' })).toBeNull();
  });

  it('cannot say anything when the bucket refuses the key', async () => {
    bucket.answerWith(() => ({ status: 403 }));

    await expect(bytes.read({ key: 'owner-1/abc' })).rejects.toBeInstanceOf(
      ArtifactUnavailableError,
    );
    await expect(bytes.stream({ key: 'owner-1/abc' })).rejects.toBeInstanceOf(
      ArtifactUnavailableError,
    );
  });
});
