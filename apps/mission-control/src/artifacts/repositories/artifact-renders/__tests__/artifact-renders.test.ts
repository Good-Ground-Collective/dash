import { ArtifactRenderAttemptCases } from '#src/artifacts/__tests__/support/cases/renders/artifact-render-attempt-cases.ts';
import { ArtifactRenderCases } from '#src/artifacts/__tests__/support/cases/renders/artifact-render-cases.ts';
import { ArtifactRenderExpiryCases } from '#src/artifacts/__tests__/support/cases/renders/artifact-render-expiry-cases.ts';
import { ArtifactRenderSettlementCases } from '#src/artifacts/__tests__/support/cases/renders/artifact-render-settlement-cases.ts';
import { ArtifactRenderDatabaseCases } from '#src/artifacts/__tests__/support/cases/renders/artifact-render-database-cases.ts';
import { ArtifactWorlds } from '#src/artifacts/__tests__/support/artifact-worlds.ts';

ArtifactWorlds.behaves('ArtifactRenders', {
  databaseName: 'dash_test_artifact_renders',
  cases: (world) => {
    ArtifactRenderCases.define(world);
    ArtifactRenderAttemptCases.define(world);
    ArtifactRenderExpiryCases.define(world);
    ArtifactRenderSettlementCases.define(world);
  },
  databaseCases: (database) => {
    ArtifactRenderDatabaseCases.define(database);
  },
});
