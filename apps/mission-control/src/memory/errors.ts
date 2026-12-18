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

/** Fastify answers with `statusCode` and `code`. */
export class MissionNoteNotFoundError extends Error {
  override name = 'MissionNoteNotFoundError';
  readonly statusCode = 404;
  readonly code = 'MISSION_NOTE_NOT_FOUND';

  constructor(props: { id: string }) {
    super(`No note ${props.id} of yours is filed under this objective`);
  }
}

/** The changes to a note name a field its kind does not keep, hold a value its field refuses, or change nothing. */
export class MissionNoteEditInvalidError extends Error {
  override name = 'MissionNoteEditInvalidError';
  readonly statusCode = 400;
  readonly code = 'MISSION_NOTE_EDIT_INVALID';

  constructor(props: { reason: string }) {
    super(props.reason);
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
