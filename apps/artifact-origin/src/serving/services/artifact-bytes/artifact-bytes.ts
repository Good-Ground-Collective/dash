/** An object being read from the bucket. */
export interface ArtifactObjectStream {
  body: ReadableStream<Uint8Array>;
  contentLength: number | null;
}

/** Read-only access to the artifact bucket. A missing key is null, never an error. */
export interface ArtifactBytes {
  /** The whole object under `key`, or null. Throws `ArtifactUnavailableError` when the bucket cannot answer. */
  read(props: { key: string }): Promise<Uint8Array | null>;
  /** The object under `key` to pass on without holding it in memory, or null. Throws `ArtifactUnavailableError` when the bucket cannot answer. */
  stream(props: { key: string }): Promise<ArtifactObjectStream | null>;
}
