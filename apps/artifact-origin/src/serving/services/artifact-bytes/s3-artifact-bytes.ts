import { AwsClient } from 'aws4fetch';
import { z } from 'zod';

import { ArtifactUnavailableError } from '#src/serving/errors.ts';
import type {
  ArtifactBytes,
  ArtifactObjectStream,
} from '#src/serving/services/artifact-bytes/artifact-bytes.ts';

const s3ArtifactBytesPropsSchema = z.object({
  endpoint: z.url(),
  region: z.string().min(1),
  bucket: z.string().min(1),
  accessKeyId: z.string().min(1),
  secretAccessKey: z.string().min(1),
});

/** Reads objects from an S3-compatible bucket by path, signing each request with SigV4 under a key that can only read. */
export class S3ArtifactBytes implements ArtifactBytes {
  private readonly client: AwsClient;
  private readonly base: string;

  constructor(props: z.input<typeof s3ArtifactBytesPropsSchema>) {
    const parsed = s3ArtifactBytesPropsSchema.parse(props);
    this.client = new AwsClient({
      accessKeyId: parsed.accessKeyId,
      secretAccessKey: parsed.secretAccessKey,
      region: parsed.region,
      service: 's3',
      retries: 0,
    });
    this.base = `${parsed.endpoint.replace(/\/+$/u, '')}/${encodeURIComponent(parsed.bucket)}`;
  }

  async read(props: { key: string }): Promise<Uint8Array | null> {
    const response = await this.get(props.key);
    return response === null
      ? null
      : new Uint8Array(await response.arrayBuffer());
  }

  async stream(props: { key: string }): Promise<ArtifactObjectStream | null> {
    const response = await this.get(props.key);
    if (response === null || response.body === null) {
      return null;
    }
    const length = Number(response.headers.get('content-length'));
    return {
      body: response.body,
      contentLength: Number.isFinite(length) && length > 0 ? length : null,
    };
  }

  private async get(key: string): Promise<Response | null> {
    const url = `${this.base}/${key.split('/').map(encodeURIComponent).join('/')}`;
    let response: Response;
    try {
      response = await this.client.fetch(url, { method: 'GET' });
    } catch (cause) {
      throw new ArtifactUnavailableError({ source: 'bucket', cause });
    }
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ArtifactUnavailableError({
        source: `bucket (answered ${response.status})`,
      });
    }
    return response;
  }
}
