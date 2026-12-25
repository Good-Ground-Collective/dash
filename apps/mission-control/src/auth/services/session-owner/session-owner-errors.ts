import { APIError } from 'better-auth/api';

/** The person's session names no workspace they are in, so there is none to create something in. */
export class NoActiveWorkspaceError extends APIError {
  override name = 'NoActiveWorkspaceError';

  constructor() {
    super('CONFLICT', {
      code: 'NO_ACTIVE_WORKSPACE',
      message: 'Switch to one of your workspaces first.',
    });
  }
}
