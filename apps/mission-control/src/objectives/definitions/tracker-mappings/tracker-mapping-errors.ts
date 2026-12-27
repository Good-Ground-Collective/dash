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

/** A GitHub organization's priority comes from labels until a field is chosen: no row applies. */
export class TrackerPriorityFieldNotChosenError extends Error {
  override name = 'TrackerPriorityFieldNotChosenError';
  readonly statusCode = 409;
  readonly code = 'PRIORITY_FIELD_NOT_CHOSEN';

  constructor() {
    super('Choose a priority field before placing its values.');
  }
}
