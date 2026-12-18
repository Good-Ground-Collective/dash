/** Fastify answers with `statusCode` and `code`. */
export class MissionNoteOwnerNotFoundError extends Error {
  override name = 'MissionNoteOwnerNotFoundError';
  readonly statusCode = 403;
  readonly code = 'MISSION_NOTE_OWNER_NOT_FOUND';

  constructor() {
    super(
      'This key belongs to no person, so there is no one to keep the note for.',
    );
  }
}

/** The insert of a note returned no row, which a successful insert always does. */
export class MissionNoteInsertError extends Error {
  override name = 'MissionNoteInsertError';

  constructor() {
    super('Storing the note returned no row.');
  }
}

/** The epic or initiative a request names has no usable id. */
export class MissionMemoryScopeInvalidError extends Error {
  override name = 'MissionMemoryScopeInvalidError';
  readonly statusCode = 400;
  readonly code = 'MISSION_MEMORY_SCOPE_INVALID';

  constructor() {
    super('The epic or initiative to recall notes for has no id.');
  }
}

/** The key asking for a mission's recall set belongs to no person, so it has no notes to read. */
export class MissionMemoryOwnerNotFoundError extends Error {
  override name = 'MissionMemoryOwnerNotFoundError';
  readonly statusCode = 403;
  readonly code = 'MISSION_MEMORY_OWNER_NOT_FOUND';

  constructor() {
    super(
      'This key belongs to no person, so there are no notes to read for it.',
    );
  }
}
