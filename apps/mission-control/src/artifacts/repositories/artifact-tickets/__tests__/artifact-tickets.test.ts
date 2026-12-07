import { ArtifactTicketCases } from '#src/artifacts/__tests__/support/cases/artifact-ticket-cases.ts';
import { ArtifactWorlds } from '#src/artifacts/__tests__/support/artifact-worlds.ts';

ArtifactWorlds.behaves('Artifact tickets', {
  databaseName: 'dash_test_artifact_tickets',
  cases: (world) => {
    ArtifactTicketCases.define(world);
  },
});
