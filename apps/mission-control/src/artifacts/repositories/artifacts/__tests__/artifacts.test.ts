import { ArtifactDatabaseCases } from '#src/artifacts/__tests__/support/cases/artifact-database-cases.ts';
import { ArtifactLookupCases } from '#src/artifacts/__tests__/support/cases/artifact-lookup-cases.ts';
import { ArtifactQuestionCases } from '#src/artifacts/__tests__/support/cases/artifact-question-cases.ts';
import { ArtifactRecordingCases } from '#src/artifacts/__tests__/support/cases/artifact-recording-cases.ts';
import { ArtifactRollbackCases } from '#src/artifacts/__tests__/support/cases/artifact-rollback-cases.ts';
import { ArtifactStatusDeliveryCases } from '#src/artifacts/__tests__/support/cases/artifact-status-delivery-cases.ts';
import { ArtifactSettlingCases } from '#src/artifacts/__tests__/support/cases/artifact-settling-cases.ts';
import { ArtifactTicketCases } from '#src/artifacts/__tests__/support/cases/artifact-ticket-cases.ts';
import { ArtifactVerdictDeliveryCases } from '#src/artifacts/__tests__/support/cases/artifact-verdict-delivery-cases.ts';
import { ArtifactWorlds } from '#src/artifacts/__tests__/support/artifact-worlds.ts';

ArtifactWorlds.behaves('Artifacts', {
  databaseName: 'dash_test_artifacts',
  cases: (world) => {
    ArtifactRecordingCases.define(world);
    ArtifactLookupCases.define(world);
    ArtifactQuestionCases.define(world);
    ArtifactSettlingCases.define(world);
    ArtifactStatusDeliveryCases.define(world);
    ArtifactVerdictDeliveryCases.define(world);
    ArtifactTicketCases.define(world);
    ArtifactRollbackCases.define(world);
  },
  databaseCases: (database) => {
    ArtifactDatabaseCases.define(database);
  },
});
