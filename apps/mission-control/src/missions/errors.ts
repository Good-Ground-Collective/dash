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
