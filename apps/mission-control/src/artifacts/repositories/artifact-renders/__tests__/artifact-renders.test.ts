import { ArtifactRenderAttemptCases } from '#src/artifacts/__tests__/support/cases/artifact-render-attempt-cases.ts';
import { ArtifactRenderCases } from '#src/artifacts/__tests__/support/cases/artifact-render-cases.ts';
import { ArtifactRenderDatabaseCases } from '#src/artifacts/__tests__/support/cases/artifact-render-database-cases.ts';
import { ArtifactWorlds } from '#src/artifacts/__tests__/support/artifact-worlds.ts';

ArtifactWorlds.behaves('ArtifactRenders', {
  databaseName: 'dash_test_artifact_renders',
  cases: (world) => {
    ArtifactRenderCases.define(world);
    ArtifactRenderAttemptCases.define(world);
  },
  databaseCases: (database) => {
    ArtifactRenderDatabaseCases.define(database);
  },
});
