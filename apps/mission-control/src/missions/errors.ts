/** Fastify answers with `statusCode` and `code`. */
export class MissionStatusVersionUnsupportedError extends Error {
  override name = 'MissionStatusVersionUnsupportedError';
  readonly statusCode = 422;
  readonly code = 'MISSION_STATUS_VERSION_UNSUPPORTED';

  constructor(props: { version: number }) {
    super(
      `Mission Control reads mission snapshots of version 1, not ${String(props.version)}.`,
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class MissionScopeMismatchError extends Error {
  override name = 'MissionScopeMismatchError';
  readonly statusCode = 422;
  readonly code = 'MISSION_SCOPE_MISMATCH';

  constructor(props: { reported: string; snapshot: string }) {
    super(
      `The report is for ${props.reported} but its snapshot was taken over ${props.snapshot}.`,
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class MissionOwnerNotFoundError extends Error {
  override name = 'MissionOwnerNotFoundError';
  readonly statusCode = 403;
  readonly code = 'MISSION_OWNER_NOT_FOUND';

  constructor() {
    super(
      'This key belongs to no person, so there is no one to keep the mission for.',
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class MissionNotFoundError extends Error {
  override name = 'MissionNotFoundError';
  readonly statusCode = 404;
  readonly code = 'MISSION_NOT_FOUND';

  constructor() {
    super(
      'No mission has reported over this objective, so there is nothing to stop.',
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class MissionCompleteError extends Error {
  override name = 'MissionCompleteError';
  readonly statusCode = 409;
  readonly code = 'MISSION_COMPLETE';

  constructor() {
    super('This mission is complete, so there is nothing to stop.');
  }
}

/** The insert kept meeting a conflict with no pending stop to answer, as a reused envelope id would cause. Envelope ids are fresh UUIDs, so this does not happen in practice. */
export class MissionStopConflictError extends Error {
  override name = 'MissionStopConflictError';

  constructor() {
    super('A stop with this id is already stored.');
  }
}
