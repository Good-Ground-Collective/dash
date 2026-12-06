import type {
  ArtifactBytes,
  ArtifactObjectStream,
} from '#src/serving/services/artifact-bytes/artifact-bytes.ts';

/** Bucket objects held in memory. */
export class InMemoryArtifactBytes implements ArtifactBytes {
  private readonly objects = new Map<string, Uint8Array>();

  put(key: string, bytes: Uint8Array): void {
    this.objects.set(key, bytes);
  }

  async read(props: { key: string }): Promise<Uint8Array | null> {
    return this.objects.get(props.key) ?? null;
  }

  async stream(props: { key: string }): Promise<ArtifactObjectStream | null> {
    const bytes = this.objects.get(props.key);
    if (bytes === undefined) {
      return null;
    }
    return {
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      contentLength: bytes.byteLength,
    };
  }
}
