import type { ArtifactMediaType } from '#src/artifacts/contracts/artifact-records.ts';

export interface ImageThumbnails {
  /** A PNG of the image no wider than `maxWidth` pixels, which is the image itself when it already is a small PNG that fits. Null when the bytes are not an image this can read. */
  make(props: {
    bytes: Uint8Array;
    mediaType: ArtifactMediaType;
    maxWidth: number;
  }): Promise<Uint8Array | null>;
}
