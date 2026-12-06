import { asc, inArray } from 'drizzle-orm';

import type { ArtifactHistory } from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactRenderRows } from '#src/artifacts/repositories/artifact-renders/artifact-render-rows.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Reads the artifacts of questions together with their versions and renders. */
export class ArtifactHistories {
  /** The artifacts made for any of the questions, oldest first, each with its versions oldest first and the renders of those versions. */
  static async forQuestions(props: {
    executor: DatabaseExecutor;
    questionIds: string[];
  }): Promise<ArtifactHistory[]> {
    if (props.questionIds.length === 0) {
      return [];
    }
    const artifacts = await props.executor
      .select()
      .from(artifactTable)
      .where(inArray(artifactTable.questionId, props.questionIds))
      .orderBy(asc(artifactTable.createdAt), asc(artifactTable.id));
    if (artifacts.length === 0) {
      return [];
    }

    const versions = await props.executor
      .select()
      .from(artifactVersionTable)
      .where(
        inArray(
          artifactVersionTable.artifactId,
          artifacts.map((artifact) => artifact.id),
        ),
      )
      .orderBy(asc(artifactVersionTable.version));
    const renders =
      versions.length === 0
        ? []
        : await props.executor
            .select()
            .from(artifactRenderTable)
            .where(
              inArray(
                artifactRenderTable.versionId,
                versions.map((version) => version.id),
              ),
            )
            .orderBy(
              asc(artifactRenderTable.variantKey),
              asc(artifactRenderTable.width),
            );
    return artifacts.map((artifact) => {
      const own = versions.filter(
        (version) => version.artifactId === artifact.id,
      );
      return {
        artifact: ArtifactRows.artifact(artifact),
        versions: own.map((version) => ArtifactRows.version(version)),
        renders: renders
          .filter((render) => own.some(({ id }) => id === render.versionId))
          .map((render) => ArtifactRenderRows.record(render)),
      };
    });
  }
}
