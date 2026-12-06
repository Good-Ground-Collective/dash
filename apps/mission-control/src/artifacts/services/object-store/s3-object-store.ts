import { createHash } from 'node:crypto';

import { AwsClient } from 'aws4fetch';
import { z } from 'zod';

import { ObjectStoreError } from '#src/artifacts/errors.ts';
import type {
  ObjectHead,
  ObjectStore,
  StoredObject,
} from '#src/artifacts/services/object-store/object-store.ts';

const s3ObjectStorePropsSchema = z.object({
  endpoint: z.url(),
  region: z.string().min(1),
  bucket: z.string().min(1),
  accessKeyId: z.string().min(1),
  secretAccessKey: z.string().min(1),
});

const defaultContentType = 'application/octet-stream';

/** Stores objects in an S3-compatible bucket, such as Linode Object Storage, addressing it by path and signing each request with SigV4. */
export class S3ObjectStore implements ObjectStore {
  private readonly client: AwsClient;
  private readonly base: string;

  constructor(props: z.input<typeof s3ObjectStorePropsSchema>) {
    const parsed = s3ObjectStorePropsSchema.parse(props);
    this.client = new AwsClient({
      accessKeyId: parsed.accessKeyId,
      secretAccessKey: parsed.secretAccessKey,
      region: parsed.region,
      service: 's3',
      retries: 0,
    });
    this.base = `${parsed.endpoint.replace(/\/+$/u, '')}/${encodeURIComponent(parsed.bucket)}`;
  }

  async put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<void> {
    const response = await this.send('put', key, {
      method: 'PUT',
      body: bytes,
      headers: {
        'content-type': contentType,
        'x-amz-content-sha256': createHash('sha256')
          .update(bytes)
          .digest('hex'),
      },
    });
    await S3ObjectStore.discard(response);
    if (!response.ok) {
      throw new ObjectStoreError({
        operation: 'put',
        key,
        storeStatusCode: response.status,
      });
    }
  }

  async get(key: string): Promise<StoredObject | null> {
    const response = await this.send('get', key, { method: 'GET' });
    if (response.status === 404) {
      await S3ObjectStore.discard(response);
      return null;
    }
    if (!response.ok) {
      await S3ObjectStore.discard(response);
      throw new ObjectStoreError({
        operation: 'get',
        key,
        storeStatusCode: response.status,
      });
    }
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get('content-type') ?? defaultContentType,
    };
  }

  async head(key: string): Promise<ObjectHead | null> {
    const response = await this.send('head', key, { method: 'HEAD' });
    await S3ObjectStore.discard(response);
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new ObjectStoreError({
        operation: 'head',
        key,
        storeStatusCode: response.status,
      });
    }
    return {
      bytes: Number(response.headers.get('content-length') ?? 0),
      contentType: response.headers.get('content-type') ?? defaultContentType,
    };
  }

  async delete(key: string): Promise<void> {
    const response = await this.send('delete', key, { method: 'DELETE' });
    await S3ObjectStore.discard(response);
    if (!response.ok && response.status !== 404) {
      throw new ObjectStoreError({
        operation: 'delete',
        key,
        storeStatusCode: response.status,
      });
    }
  }

  private async send(
    operation: string,
    key: string,
    init: RequestInit,
  ): Promise<Response> {
    const url = `${this.base}/${key.split('/').map(encodeURIComponent).join('/')}`;
    try {
      return await this.client.fetch(url, init);
    } catch (cause) {
      throw new ObjectStoreError({
        operation,
        key,
        storeStatusCode: null,
        cause,
      });
    }
  }

  /** Releases the connection behind a response whose body is not read. */
  private static async discard(response: Response): Promise<void> {
    await response.body?.cancel();
  }
}
