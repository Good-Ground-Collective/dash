import { and, eq } from 'drizzle-orm';

import type { ArtifactRenderTarget } from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactRenderRows } from '#src/artifacts/repositories/artifact-renders/artifact-render-rows.ts';
import type { EndRenderResult } from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Ends pending renders, by the render's target and, when the caller holds a claim, only while that claim is the current one. */
export class ArtifactRenderEndings {
  /** The condition that picks out the render at `target`, held by `claimId` when one is given. */
  static target(props: {
    target: ArtifactRenderTarget;
    claimId: string | undefined;
  }) {
    const { target, claimId } = props;
    return and(
      eq(artifactRenderTable.versionId, target.versionId),
      eq(artifactRenderTable.variantKey, target.variantKey),
      eq(artifactRenderTable.width, target.width),
      claimId === undefined
        ? undefined
        : eq(artifactRenderTable.claimId, claimId),
    );
  }

  static async end(props: {
    executor: DatabaseExecutor;
    target: ArtifactRenderTarget;
    claimId: string | undefined;
    set: Partial<typeof artifactRenderTable.$inferInsert>;
  }): Promise<EndRenderResult> {
    const { executor } = props;
    const [ended] = await executor
      .update(artifactRenderTable)
      .set(props.set)
      .where(
        and(
          ArtifactRenderEndings.target(props),
          eq(artifactRenderTable.status, 'pending'),
        ),
      )
      .returning();
    if (ended !== undefined) {
      return {
        outcome: 'ended',
        render: ArtifactRenderRows.record(ended),
      };
    }

    const [existing] = await executor
      .select()
      .from(artifactRenderTable)
      .where(ArtifactRenderEndings.target(props));
    return existing === undefined
      ? { outcome: 'notFound' }
      : {
          outcome: 'alreadySettled',
          render: ArtifactRenderRows.record(existing),
        };
  }
}
