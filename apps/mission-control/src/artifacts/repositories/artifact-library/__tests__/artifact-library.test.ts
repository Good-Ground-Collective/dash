import { ArtifactLibraryCases } from '#src/artifacts/__tests__/support/cases/library/artifact-library-cases.ts';
import { ArtifactWorlds } from '#src/artifacts/__tests__/support/artifact-worlds.ts';

ArtifactWorlds.behaves('Artifact library', {
  databaseName: 'dash_test_artifact_library',
  cases: (world) => {
    ArtifactLibraryCases.define(world);
  },
});
