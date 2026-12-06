/** Where a thumbnail lives in the artifact bucket. Mission Control's renderer writes it under the same key, `ArtifactObjectKeys.thumbnail`, so a change here is a change there. */
export class ThumbnailObjectKey {
  static of(props: { sha256: string }): string {
    return `thumbnails/${props.sha256}.png`;
  }
}
