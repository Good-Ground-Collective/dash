import { UuidV5 } from '#src/platform/services/uuid-v5/uuid-v5.ts';

const workspaceNamespace = '6b0d7a52-3f0e-4c1b-9a86-2d5e8c4f1a37';

/**
 * The workspace of the people a deployment already had when workspaces arrived. Its id is fixed,
 * so SQL backfills can name it. A deployment set up since has its own workspace instead, and no
 * row with this id.
 */
export const foundingWorkspaceId = UuidV5.of({
  namespace: workspaceNamespace,
  name: 'Good Ground Collective',
});
