import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { GateArtifactVersions } from '#src/questions/services/question-artifact-gate/__tests__/support/gate-artifact-versions.ts';

const bulkArtifactCardsPropsSchema = z.object({
  database: z.custom<Database>(),
  principalId: z.uuid(),
  ownerUserId: z.uuid(),
});

/** Many open artifact cards written in three statements, each as accepting an owner artifact leaves it: an artifact with one accepted version for the owner, and an open card for `ownerUserId` that opened after `after`. */
export class BulkArtifactCards {
  private readonly database: Database;
  private readonly principalId: string;
  private readonly ownerUserId: string;

  constructor(props: z.input<typeof bulkArtifactCardsPropsSchema>) {
    const parsed = bulkArtifactCardsPropsSchema.parse(props);
    this.database = parsed.database;
    this.principalId = parsed.principalId;
    this.ownerUserId = parsed.ownerUserId;
  }

  /** Opens `count` cards for `ownerUserId`, one millisecond apart, the first a second after `after`. */
  async open(props: { count: number; after: Date }): Promise<void> {
    const versions = Array.from({ length: props.count }, (_, index) => ({
      index,
      ...GateArtifactVersions.input({
        principalId: this.principalId,
        versionId: randomUUID(),
        artifactId: randomUUID(),
        version: 1,
        audience: 'owner',
      }),
    }));
    await this.database.system.insert(artifactTable).values(
      versions.map((version) => ({
        id: version.artifactId,
        serviceProfileId: version.principalId,
        workspaceId: version.workspaceId,
        sessionId: version.sessionId,
        agentId: version.agentId,
        title: version.title,
        kind: version.kind,
        links: version.links,
        latestVersion: version.version,
      })),
    );
    await this.database.system.insert(artifactVersionTable).values(
      versions.map((version) => ({
        id: version.versionId,
        artifactId: version.artifactId,
        version: version.version,
        title: version.title,
        kind: version.kind,
        links: version.links,
        audience: version.audience,
        widths: version.widths,
        variants: version.variants,
        addresses: version.addresses,
        status: 'accepted' as const,
      })),
    );
    await this.database.system.insert(needsYouItemTable).values(
      versions.map((version) => ({
        workspaceId: version.workspaceId,
        kind: 'artifact_to_look_at' as const,
        ownerUserId: this.ownerUserId,
        artifactId: version.artifactId,
        openedAt: new Date(props.after.getTime() + 1000 + version.index),
      })),
    );
  }
}
