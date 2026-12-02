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

/** The id names no initiative or epic in the signed-in person's connections. */
export class ObjectiveNotFoundError extends Error {
  override name = 'ObjectiveNotFoundError';
  readonly statusCode = 404;
  readonly code = 'OBJECTIVE_NOT_FOUND';

  constructor(props: { id: string }) {
    super(`No initiative or epic ${props.id} in your connections`);
  }
}

/** The connection is not the signed-in person's, or its tracker has never reported that status. */
export class StatusStageNotFoundError extends Error {
  override name = 'StatusStageNotFoundError';
  readonly statusCode = 404;
  readonly code = 'STATUS_NOT_FOUND';

  constructor(props: { statusName: string }) {
    super(`No status ${props.statusName} in your connections`);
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

/** The node id names no orphan of the signed-in person's. */
export class OrphanNotFoundError extends Error {
  override name = 'OrphanNotFoundError';
  readonly statusCode = 404;
  readonly code = 'ORPHAN_NOT_FOUND';

  constructor(props: { nodeId: string }) {
    super(`No orphaned objective ${props.nodeId} of yours`);
  }
}

/** Moving onto an objective that has its own overlay would overwrite what the person set there. */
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
