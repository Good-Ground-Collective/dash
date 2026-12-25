/** The person already belongs to the workspace. Fastify answers with `statusCode` and `code`. */
export class WorkspaceMemberExistsError extends Error {
  override name = 'WorkspaceMemberExistsError';
  readonly statusCode = 409;
  readonly code = 'WORKSPACE_MEMBER_EXISTS';

  constructor() {
    super('That person is already in the workspace.');
  }
}

/** The database accepted a workspace write and returned no row to read back. */
export class WorkspaceStoreWriteError extends Error {
  override name = 'WorkspaceStoreWriteError';

  constructor() {
    super('Storing the workspace returned no row.');
  }
}
