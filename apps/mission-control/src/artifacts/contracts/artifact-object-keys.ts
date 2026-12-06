/** Names a principal's content object in the bucket, so deleting one principal never strands or breaks another's. */
export class ArtifactObjectKeys {
  static of(props: { principalId: string; sha256: string }): string {
    return `${props.principalId}/${props.sha256}`;
  }
}
