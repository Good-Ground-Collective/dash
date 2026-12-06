import { ArtifactCommentCases } from '#src/artifacts/__tests__/support/cases/artifact-comment-cases.ts';
import { ArtifactCommentDatabaseCases } from '#src/artifacts/__tests__/support/cases/artifact-comment-database-cases.ts';
import { ArtifactWorlds } from '#src/artifacts/__tests__/support/artifact-worlds.ts';

ArtifactWorlds.behaves('Artifact comments', {
  databaseName: 'dash_test_artifact_comments',
  cases: (world) => {
    ArtifactCommentCases.define(world);
  },
  databaseCases: (database) => {
    ArtifactCommentDatabaseCases.define(database);
  },
});
