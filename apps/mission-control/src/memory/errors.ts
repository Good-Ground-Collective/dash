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
