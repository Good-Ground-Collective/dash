import {
  ProjectsTokenRejectedError,
  TrackerAccountUnsupportedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import {
  FieldMappingFieldsUnreadableError,
  FieldMappingProjectsTokenError,
  FieldMappingRateLimitedError,
} from '#src/objectives/errors.ts';

/**
 * Names the error a person sees when a tracker doesn't list its fields. None repeats what the
 * tracker said.
 */
export class TrackerFieldFailure {
  /** The caller raises what this returns. */
  static of(cause: unknown): Error {
    if (cause instanceof TrackerRateLimitedError) {
      return new FieldMappingRateLimitedError({
        resetAt: cause.resetAt,
        cause,
      });
    }
    if (
      cause instanceof ProjectsTokenRejectedError ||
      cause instanceof TrackerAccountUnsupportedError
    ) {
      return new FieldMappingProjectsTokenError({ cause });
    }
    return new FieldMappingFieldsUnreadableError({ cause });
  }
}
