import { ArtifactCommentCases } from '#src/artifacts/__tests__/support/cases/artifact-comment-cases.ts';
import { ArtifactTextAnchorCases } from '#src/artifacts/__tests__/support/cases/text-anchors/artifact-text-anchor-cases.ts';
import { ArtifactCommentDeliveryCases } from '#src/artifacts/__tests__/support/cases/artifact-comment-delivery-cases.ts';
import { ArtifactCommentDatabaseCases } from '#src/artifacts/__tests__/support/cases/artifact-comment-database-cases.ts';
import { ArtifactCommentWorkspaceCases } from '#src/artifacts/__tests__/support/cases/workspaces/artifact-comment-workspace-cases.ts';
import { ArtifactWorlds } from '#src/artifacts/__tests__/support/artifact-worlds.ts';

ArtifactWorlds.behaves('Artifact comments', {
  databaseName: 'dash_test_artifact_comments',
  cases: (world) => {
    ArtifactCommentCases.define(world);
    ArtifactCommentWorkspaceCases.define(world);
    ArtifactTextAnchorCases.define(world);
    ArtifactCommentDeliveryCases.define(world);
  },
  databaseCases: (database) => {
    ArtifactCommentDatabaseCases.define(database);
  },
});
