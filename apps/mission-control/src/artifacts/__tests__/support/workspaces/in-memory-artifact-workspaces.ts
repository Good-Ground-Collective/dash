/** The workspace of each artifact held in memory, as the `artifact.workspace_id` column holds it. */
export class InMemoryArtifactWorkspaces {
  private readonly workspaceIds = new Map<string, string>();

  /** Places the artifact in `workspaceId`, unless it is in one already, since a later version never moves it. */
  keepFirst(artifactId: string, workspaceId: string): void {
    if (!this.workspaceIds.has(artifactId)) {
      this.workspaceIds.set(artifactId, workspaceId);
    }
  }

  of(artifactId: string): string | undefined {
    return this.workspaceIds.get(artifactId);
  }
}
