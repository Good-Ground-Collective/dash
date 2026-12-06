import { AwsClient } from 'aws4fetch';
import { afterEach, expect, it, vi } from 'vitest';

import { ObjectStoreError } from '#src/artifacts/errors.ts';
import type { FakeS3Server } from '#src/artifacts/services/object-store/__tests__/support/fake-s3-server.ts';
import { ObjectStoreContract } from '#src/artifacts/services/object-store/__tests__/support/object-store-contract.ts';
import { S3ObjectStore } from '#src/artifacts/services/object-store/s3-object-store.ts';

const { KEY: key, HTML: html } = ObjectStoreContract;

/** What only the S3 store does: addressing, signing and failing. */
export class S3ObjectStoreCases {
  static define(props: {
    server: () => FakeS3Server;
    store: () => S3ObjectStore;
  }): void {
    S3ObjectStoreCases.addressing(props);
    S3ObjectStoreCases.signing(props);
    S3ObjectStoreCases.failing(props);
    S3ObjectStoreCases.discarding(props);
  }

  private static addressing(props: {
    server: () => FakeS3Server;
    store: () => S3ObjectStore;
  }): void {
    it('addresses the object by bucket and key', async () => {
      await props.store().put(key, html, 'text/html');

      expect(props.server().paths).toContain(`/dash-artifacts/${key}`);
    });
  }

  private static signing(props: {
    server: () => FakeS3Server;
    store: () => S3ObjectStore;
  }): void {
    it('signs every request with SigV4 for the region and S3', async () => {
      const { server, store } = props;
      server().requests.length = 0;

      await store().put(key, html, 'text/html');
      await store().get(key);
      await store().head(key);
      await store().delete(key);

      expect(server().requests.map((request) => request.method)).toEqual([
        'PUT',
        'GET',
        'HEAD',
        'DELETE',
      ]);
      for (const request of server().requests) {
        expect(request.authorization).toMatch(
          /^AWS4-HMAC-SHA256 Credential=test-access-key-id\/\d{8}\/us-southeast-1\/s3\/aws4_request, SignedHeaders=[a-z0-9;-]*host[a-z0-9;-]*, Signature=[0-9a-f]{64}$/u,
        );
        expect(request.amzDate).toMatch(/^\d{8}T\d{6}Z$/u);
      }
    });

    it('never sends the secret key', async () => {
      props.server().requests.length = 0;

      await props.store().put(key, html, 'text/html');

      expect(JSON.stringify(props.server().requests)).not.toContain(
        'test-secret-access-key',
      );
    });
  }

  private static failing(props: {
    server: () => FakeS3Server;
    store: () => S3ObjectStore;
  }): void {
    it('throws a typed error when the store refuses a request', async () => {
      props.server().failNextWith(503);

      await expect(
        props.store().put(key, html, 'text/html'),
      ).rejects.toMatchObject({
        name: 'ObjectStoreError',
        operation: 'put',
        key,
        storeStatusCode: 503,
      });
      props.server().failNextWith(500);
      await expect(props.store().get(key)).rejects.toBeInstanceOf(
        ObjectStoreError,
      );
    });

    it('throws a typed error when the store cannot be reached', async () => {
      const unreachable = new S3ObjectStore({
        endpoint: 'http://127.0.0.1:1',
        region: 'us-southeast-1',
        bucket: 'dash-artifacts',
        accessKeyId: 'test-access-key-id',
        secretAccessKey: 'test-secret-access-key',
      });

      await expect(unreachable.head(key)).rejects.toMatchObject({
        name: 'ObjectStoreError',
        storeStatusCode: null,
      });
    });
  }

  private static discarding(props: {
    server: () => FakeS3Server;
    store: () => S3ObjectStore;
  }): void {
    type Call = (store: S3ObjectStore) => Promise<void>;
    const calls: [string, Call, number[]][] = [
      ['put', (store) => store.put(key, html, 'text/html'), [200, 500]],
      [
        'get',
        async (store) => {
          await store.get(key);
        },
        [404, 500],
      ],
      [
        'head',
        async (store) => {
          await store.head(key);
        },
        [200, 404, 500],
      ],
      ['delete', (store) => store.delete(key), [200, 404, 500]],
    ];
    afterEach(() => {
      vi.restoreAllMocks();
    });

    for (const [operation, call, statuses] of calls) {
      for (const status of statuses) {
        it(`cancels the body of a ${status} answer to ${operation}`, async () => {
          let cancelled = false;
          vi.spyOn(AwsClient.prototype, 'fetch').mockImplementation(
            async () =>
              new Response(
                new ReadableStream({
                  cancel: () => {
                    cancelled = true;
                  },
                }),
                { status },
              ),
          );

          await call(props.store()).catch(() => undefined);

          expect(cancelled).toBe(true);
        });
      }
    }
  }
}
