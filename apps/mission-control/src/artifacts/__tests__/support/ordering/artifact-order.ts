/** The order artifacts come back in. */
export class ArtifactOrder {
  /** Orders artifacts as the Postgres repository does: by when each was created, then by id. */
  static oldestFirst(
    left: { createdAt: Date; id: string },
    right: { createdAt: Date; id: string },
  ): number {
    return (
      left.createdAt.getTime() - right.createdAt.getTime() ||
      left.id.localeCompare(right.id)
    );
  }
}
