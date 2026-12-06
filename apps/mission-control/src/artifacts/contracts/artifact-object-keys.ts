/** Names the objects the artifact bucket holds, so deleting one principal never strands or breaks another's. */
export class ArtifactObjectKeys {
  /** A principal's content object, under the principal that uploaded it. */
  static of(props: { principalId: string; sha256: string }): string {
    return `${props.principalId}/${props.sha256}`;
  }

  /** A rendered thumbnail, shared by whoever's artifacts it shows. Its content hash names it, and `thumbnails/` can never be a principal's id, so no content object collides with it. The artifact origin reads thumbnails at this key. */
  static thumbnail(props: { sha256: string }): string {
    return `thumbnails/${props.sha256}.png`;
  }
}
