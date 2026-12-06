/** Where a browser fetches a thumbnail, which the artifact origin serves under its content hash. */
export class ArtifactThumbnailUrls {
  static of(props: { origin: string; sha256: string }): string {
    return `${props.origin}/t/${props.sha256}.png`;
  }
}
