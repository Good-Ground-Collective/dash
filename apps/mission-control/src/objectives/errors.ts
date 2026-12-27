/** An owned connection without an installation, or without the person who made it, can't be read with the app. */
export class ObjectiveConnectionUnreadableError extends Error {
  override name = 'ObjectiveConnectionUnreadableError';

  constructor(props: { connectionId: string }) {
    super(
      `Connection ${props.connectionId} has no installation or connecting person to read for`,
    );
  }
}

/** A personal account's stored Projects token no longer opens, as after the Projects token secret changed. Its owner adds one again. */
export class ObjectiveProjectsTokenUnreadableError extends Error {
  override name = 'ObjectiveProjectsTokenUnreadableError';

  constructor(props: { connectionId: string }) {
    super(
      `Connection ${props.connectionId} holds a Projects token that no longer opens`,
    );
  }
}

/** A Jira site's stored token no longer opens, as after the Jira token secret changed. Its owner adds the site again. */
export class ObjectiveJiraCredentialsUnreadableError extends Error {
  override name = 'ObjectiveJiraCredentialsUnreadableError';
  readonly statusCode = 422;
  readonly code = 'JIRA_CREDENTIALS_UNREADABLE';

  constructor(props: { connectionId: string }) {
    super(
      `Connection ${props.connectionId} holds Jira credentials that no longer open`,
    );
  }
}

export class ObjectiveInstallationSuspendedError extends Error {
  override name = 'ObjectiveInstallationSuspendedError';

  constructor() {
    super('The app installation is suspended, so Dash can’t read its tracker.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ObjectivesSignInRequiredError extends Error {
  override name = 'ObjectivesSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to read your objectives.');
  }
}

/** The id names no initiative or epic in the workspace's connections. */
export class ObjectiveNotFoundError extends Error {
  override name = 'ObjectiveNotFoundError';
  readonly statusCode = 404;
  readonly code = 'OBJECTIVE_NOT_FOUND';

  constructor(props: { id: string }) {
    super(`No initiative or epic ${props.id} in this workspace’s connections`);
  }
}

/** Sync now was asked for this connection too recently. */
export class ObjectiveSyncCooldownError extends Error {
  override name = 'ObjectiveSyncCooldownError';
  readonly statusCode = 429;
  readonly code = 'OBJECTIVE_SYNC_COOLDOWN';
  readonly retryAfterSeconds: number;

  constructor(props: { retryAfterSeconds: number }) {
    super(
      `This connection was just synced. Try again in ${String(props.retryAfterSeconds)} seconds.`,
    );
    this.retryAfterSeconds = props.retryAfterSeconds;
  }
}

/** The workspace holds no such status to move. */
export class StatusStageNotFoundError extends Error {
  override name = 'StatusStageNotFoundError';
  readonly statusCode = 404;
  readonly code = 'STATUS_NOT_FOUND';

  constructor(props: { statusName: string }) {
    super(`No status ${props.statusName} in this workspace’s connections`);
  }
}

/** A stage row reads its values from one source, so another's can't join them. */
export class TrackerStageSourceConflictError extends Error {
  override name = 'TrackerStageSourceConflictError';
  readonly statusCode = 409;
  readonly code = 'STAGE_SOURCE_CONFLICT';

  constructor(props: { stage: string; source: string }) {
    super(
      `The ${props.stage} row reads from ${props.source}. Empty it before reading from another source.`,
    );
  }
}

/** A tracker value maps to one stage, and another row already holds it. */
export class TrackerValueAlreadyMappedError extends Error {
  override name = 'TrackerValueAlreadyMappedError';
  readonly statusCode = 409;
  readonly code = 'VALUE_ALREADY_MAPPED';

  constructor(props: { cause?: unknown } = {}) {
    super('That value is already mapped to another stage.', {
      cause: props.cause,
    });
  }
}

/** The id names no mapping of the caller's workspace. */
export class TrackerMappingNotFoundError extends Error {
  override name = 'TrackerMappingNotFoundError';
  readonly statusCode = 404;
  readonly code = 'TRACKER_MAPPING_NOT_FOUND';

  constructor(props: { mappingId: string }) {
    super(`No mapping ${props.mappingId} in this workspace`);
  }
}

/** A GitHub row reads labels or Project Status, and a Jira row only ever reads statuses. */
export class TrackerStageSourceInvalidError extends Error {
  override name = 'TrackerStageSourceInvalidError';
  readonly statusCode = 400;
  readonly code = 'STAGE_SOURCE_INVALID';

  constructor(props: { provider: 'github' | 'jira' }) {
    super(
      props.provider === 'github'
        ? 'Choose Label or Project Status for the row’s values.'
        : 'A Jira row reads statuses, so it takes no source.',
    );
  }
}

/** A GitHub organization's priority comes from labels until a field is chosen, so no row applies. */
export class TrackerPriorityFieldNotChosenError extends Error {
  override name = 'TrackerPriorityFieldNotChosenError';
  readonly statusCode = 409;
  readonly code = 'PRIORITY_FIELD_NOT_CHOSEN';

  constructor() {
    super('Choose a priority field before placing its values.');
  }
}

/** Dash keeps a priority, due date or manual progress only while the tracker has none of its own. */
export class TrackerOwnsFieldError extends Error {
  override name = 'TrackerOwnsFieldError';
  readonly statusCode = 409;
  readonly code = 'TRACKER_OWNS_FIELD';

  constructor(props: { field: string }) {
    super(
      `The tracker already sets ${props.field}. Change it there instead of in Dash.`,
    );
  }
}

/** The node id names no orphan of the active workspace's. */
export class OrphanNotFoundError extends Error {
  override name = 'OrphanNotFoundError';
  readonly statusCode = 404;
  readonly code = 'ORPHAN_NOT_FOUND';

  constructor(props: { nodeId: string }) {
    super(`No orphaned objective ${props.nodeId} in this workspace`);
  }
}

/** Moving onto an objective that has its own overlay would overwrite what the workspace set there. */
export class OverlayAlreadyOnTargetError extends Error {
  override name = 'OverlayAlreadyOnTargetError';
  readonly statusCode = 409;
  readonly code = 'TARGET_HAS_OVERLAY';

  constructor(props: { targetNodeId: string }) {
    super(
      `${props.targetNodeId} already has settings of its own in Dash. Pick another objective.`,
    );
  }
}

export class ObjectiveReconcileNotRegisteredError extends Error {
  override name = 'ObjectiveReconcileNotRegisteredError';

  constructor() {
    super('Register the objective reconcile workflows before using them');
  }
}

export class OverlayNotSavedError extends Error {
  override name = 'OverlayNotSavedError';

  constructor() {
    super('Postgres returned no overlay row from the upsert');
  }
}

/**
 * The connection is not one of the signed-in person's that Dash can list fields for, or doesn't
 * exist: the same answer for both, so ids can't be probed.
 */
export class FieldMappingConnectionNotFoundError extends Error {
  override name = 'FieldMappingConnectionNotFoundError';
  readonly statusCode = 404;
  readonly code = 'FIELD_MAPPING_CONNECTION_NOT_FOUND';

  constructor(props: { connectionId: string }) {
    super(`No connection ${props.connectionId} of yours`);
  }
}

/**
 * The GitHub login owns none of the Projects followed on the connection, or the Jira site shows no
 * space with that key.
 */
export class FieldMappingScopeNotFoundError extends Error {
  override name = 'FieldMappingScopeNotFoundError';
  readonly statusCode = 404;
  readonly code = 'FIELD_MAPPING_SCOPE_NOT_FOUND';

  constructor(props: { scope: string; cause?: unknown }) {
    super(
      `There are no fields of yours to list under ${props.scope}. Check the organization login or space key.`,
      { cause: props.cause },
    );
  }
}

/** The tracker gave no usable list of fields. */
export class FieldMappingFieldsUnreadableError extends Error {
  override name = 'FieldMappingFieldsUnreadableError';
  readonly statusCode = 502;
  readonly code = 'FIELD_MAPPING_FIELDS_UNREADABLE';

  constructor(props: { cause: unknown }) {
    super('The tracker didn’t list its fields. Try again in a moment.', {
      cause: props.cause,
    });
  }
}

/**
 * A personal account's Projects need its owner's Projects token, which is missing or no longer
 * accepted.
 */
export class FieldMappingProjectsTokenError extends Error {
  override name = 'FieldMappingProjectsTokenError';
  readonly statusCode = 422;
  readonly code = 'FIELD_MAPPING_PROJECTS_TOKEN';

  constructor(props: { cause: unknown }) {
    super('Add a Projects token for this account to list its fields.', {
      cause: props.cause,
    });
  }
}

/** The tracker's hourly budget is spent until `resetAt`. */
export class FieldMappingRateLimitedError extends Error {
  override name = 'FieldMappingRateLimitedError';
  readonly statusCode = 429;
  readonly code = 'FIELD_MAPPING_RATE_LIMITED';

  constructor(props: { resetAt: Date; cause: unknown }) {
    super(
      `The tracker’s rate limit is used up. Try again after ${props.resetAt.toISOString().slice(11, 16)} UTC.`,
      { cause: props.cause },
    );
  }
}

/**
 * The tracker refused the stored credentials, so asking again can't work until they are replaced.
 */
export class FieldMappingTrackerRefusedError extends Error {
  override name = 'FieldMappingTrackerRefusedError';
  readonly statusCode = 422;
  readonly code = 'FIELD_MAPPING_TRACKER_REFUSED';

  constructor(props: { cause: unknown }) {
    super(
      'The tracker refused the stored credentials. Add them again with access to these fields.',
      { cause: props.cause },
    );
  }
}

/**
 * A followed Project was deleted or can no longer be read, so no complete list exists.
 */
export class FieldMappingProjectUnreadableError extends Error {
  override name = 'FieldMappingProjectUnreadableError';
  readonly statusCode = 422;
  readonly code = 'FIELD_MAPPING_PROJECT_UNREADABLE';

  constructor(props: { cause: unknown }) {
    super(
      'A followed Project can’t be read. Stop following it or restore access to it.',
      { cause: props.cause },
    );
  }
}

/**
 * The connection is not the signed-in person's, the scope is none of its organizations or spaces,
 * or Dash has never seen that value: one answer for all, so ids can't be probed.
 */
export class FieldMappingNotFoundError extends Error {
  override name = 'FieldMappingNotFoundError';
  readonly statusCode = 404;
  readonly code = 'FIELD_MAPPING_NOT_FOUND';

  constructor(props: { scope: string }) {
    super(`No such mapping under ${props.scope} in your connections`);
  }
}
