import { asc, inArray } from 'drizzle-orm';

import type { ArtifactHistory } from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Reads the artifacts of questions together with their versions. */
export class ArtifactHistories {
  /** The artifacts made for any of the questions, oldest first, each with its versions oldest first. */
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
    return artifacts.map((artifact) => ({
      artifact: ArtifactRows.artifact(artifact),
      versions: versions
        .filter((version) => version.artifactId === artifact.id)
        .map((version) => ArtifactRows.version(version)),
    }));
  }
}
