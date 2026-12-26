import { z } from 'zod';

import type { ArtifactVersionRecord } from '#src/artifacts/contracts/artifact-records.ts';
import type { SettleVersionResult } from '#src/artifacts/repositories/artifacts/artifacts.ts';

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

  /** The answer to settling `version`, with the workspace of its artifact. */
  settled(version: ArtifactVersionRecord): SettleVersionResult {
    const workspaceId = z.string().parse(this.of(version.artifactId));
    return { outcome: 'settled', version, workspaceId };
  }
}
