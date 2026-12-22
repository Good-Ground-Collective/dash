/** Names the objects the artifact bucket holds for task images, apart from artifact content, whose keys start with a principal's id. */
export class TaskImageObjectKeys {
  /** An owner's image, shared by every task of theirs that holds it. */
  static of(props: { ownerUserId: string; sha256: string }): string {
    return `tasks/${props.ownerUserId}/${props.sha256}`;
  }
}
