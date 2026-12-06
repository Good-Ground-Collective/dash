import { afterAll, beforeAll, describe } from 'vitest';

import { InMemoryObjectStore } from '#src/artifacts/__tests__/support/in-memory-object-store.ts';
import { FakeS3Server } from '#src/artifacts/services/object-store/__tests__/support/fake-s3-server.ts';
import { ObjectStoreContract } from '#src/artifacts/services/object-store/__tests__/support/object-store-contract.ts';
import { S3ObjectStoreCases } from '#src/artifacts/services/object-store/__tests__/support/s3-object-store-cases.ts';
import { S3ObjectStore } from '#src/artifacts/services/object-store/s3-object-store.ts';

const memory = new InMemoryObjectStore();
ObjectStoreContract.define('InMemoryObjectStore', () => memory);

describe('S3ObjectStore against a local fake S3', () => {
  let server: FakeS3Server | undefined;
  let store: S3ObjectStore | undefined;

  beforeAll(async () => {
    server = await FakeS3Server.start();
    store = new S3ObjectStore({
      endpoint: server.url,
      region: 'us-southeast-1',
      bucket: 'dash-artifacts',
      accessKeyId: 'test-access-key-id',
      secretAccessKey: 'test-secret-access-key',
    });
  });

  afterAll(async () => {
    await server?.close();
  });

  const running = () => {
    if (server === undefined || store === undefined) {
      throw new TypeError('The fake S3 server has not started');
    }
    return { server, store };
  };

  ObjectStoreContract.define('as an ObjectStore', () => running().store);
  S3ObjectStoreCases.define({
    server: () => running().server,
    store: () => running().store,
  });
});
