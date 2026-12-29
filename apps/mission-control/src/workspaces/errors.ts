import { APIError } from 'better-auth/api';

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

/** No signed-in person is behind the request. */
export class WorkspaceSignInRequiredError extends Error {
  override name = 'WorkspaceSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'WORKSPACE_SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to use workspaces.');
  }
}

/** A signed-in person asked for a workspace's data while their session names no workspace they are in. Fastify answers with `statusCode` and `code`. */
export class ActiveWorkspaceRequiredError extends Error {
  override name = 'ActiveWorkspaceRequiredError';
  readonly statusCode = 409;
  readonly code = 'NO_ACTIVE_WORKSPACE';

  constructor() {
    super('Switch to one of your workspaces first.');
  }
}

/** The person has no workspace with that id. One that exists and isn't theirs answers the same. */
export class WorkspaceNotFoundError extends Error {
  override name = 'WorkspaceNotFoundError';
  readonly statusCode = 404;
  readonly code = 'WORKSPACE_NOT_FOUND';

  constructor() {
    super('You have no workspace with that id.');
  }
}

/** The workspace has no member with that id. */
export class WorkspaceMemberNotFoundError extends Error {
  override name = 'WorkspaceMemberNotFoundError';
  readonly statusCode = 404;
  readonly code = 'WORKSPACE_MEMBER_NOT_FOUND';

  constructor() {
    super('This workspace has no member with that id.');
  }
}

/** The change would leave the workspace without an owner. */
export class WorkspaceLastOwnerError extends Error {
  override name = 'WorkspaceLastOwnerError';
  readonly statusCode = 409;
  readonly code = 'WORKSPACE_LAST_OWNER';

  constructor() {
    super('A workspace needs an owner. Make someone else an owner first.');
  }
}

/** A committed membership change that one or more of its listeners failed to act on. */
export class MembershipListenersFailedError extends AggregateError {
  override name = 'MembershipListenersFailedError';

  constructor(failures: unknown[]) {
    super(failures, 'Not every listener acted on the membership change.');
  }
}

/** The person's role in their workspace doesn't hold the permission. Fastify answers with `statusCode` and `code`. */
export class WorkspacePermissionDeniedError extends Error {
  override name = 'WorkspacePermissionDeniedError';
  readonly statusCode = 403;
  readonly code = 'WORKSPACE_PERMISSION_DENIED';

  constructor() {
    super('Your role in this workspace doesn’t allow that.');
  }
}

/**
 * Why an invite link, or the account it asks for, can't be used. Raised by Fastify routes and inside
 * Better Auth alike, so each carries `code` where Fastify reads it and in the body Better Auth sends.
 */
export class InviteRefusedError extends APIError {
  override name = 'InviteRefusedError';
  readonly code: string;

  constructor(props: {
    status: 'NOT_FOUND' | 'CONFLICT' | 'GONE';
    code: string;
    message: string;
  }) {
    super(props.status, { code: props.code, message: props.message });
    this.code = props.code;
  }
}

export class InviteUnknownError extends InviteRefusedError {
  override name = 'InviteUnknownError';

  constructor() {
    super({
      status: 'NOT_FOUND',
      code: 'INVITE_UNKNOWN',
      message: 'That invite link doesn’t exist.',
    });
  }
}

export class InviteExpiredError extends InviteRefusedError {
  override name = 'InviteExpiredError';

  constructor() {
    super({
      status: 'GONE',
      code: 'INVITE_EXPIRED',
      message: 'That invite link has expired.',
    });
  }
}

export class InviteUsedError extends InviteRefusedError {
  override name = 'InviteUsedError';

  constructor() {
    super({
      status: 'CONFLICT',
      code: 'INVITE_USED',
      message: 'That invite link has already been used.',
    });
  }
}

export class InviteRevokedError extends InviteRefusedError {
  override name = 'InviteRevokedError';

  constructor() {
    super({
      status: 'GONE',
      code: 'INVITE_REVOKED',
      message: 'That invite link was revoked.',
    });
  }
}

export class InviteEmailTakenError extends InviteRefusedError {
  override name = 'InviteEmailTakenError';

  constructor() {
    super({
      status: 'CONFLICT',
      code: 'INVITE_EMAIL_TAKEN',
      message:
        'An account already uses that email. Sign in, then open the link again.',
    });
  }
}

/** The active workspace has no invite with that id. One that belongs to another workspace answers the same. */
export class InviteNotFoundError extends Error {
  override name = 'InviteNotFoundError';
  readonly statusCode = 404;
  readonly code = 'INVITE_NOT_FOUND';

  constructor() {
    super('This workspace has no invite with that id.');
  }
}

/** The deployment has no prices for the model, so a workspace can't pick it. */
export class BriefingModelNotOfferedError extends Error {
  override name = 'BriefingModelNotOfferedError';
  readonly statusCode = 400;
  readonly code = 'BRIEFING_MODEL_NOT_OFFERED';

  constructor() {
    super('That briefing model isn’t offered.');
  }
}
