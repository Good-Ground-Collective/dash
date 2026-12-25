import {
  ProjectsTokenRejectedError,
  TrackerAccessRefusedError,
  TrackerAccountUnsupportedError,
  TrackerProjectUnreadableError,
  TrackerRateLimitedError,
  TrackerScopeNotFoundError,
} from '@dash/integrations-core';

import {
  FieldMappingFieldsUnreadableError,
  FieldMappingProjectsTokenError,
  FieldMappingProjectUnreadableError,
  FieldMappingRateLimitedError,
  FieldMappingScopeNotFoundError,
  FieldMappingTrackerRefusedError,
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
    if (cause instanceof TrackerScopeNotFoundError) {
      return new FieldMappingScopeNotFoundError({ scope: cause.scope, cause });
    }
    if (cause instanceof TrackerAccessRefusedError) {
      return new FieldMappingTrackerRefusedError({ cause });
    }
    if (cause instanceof TrackerProjectUnreadableError) {
      return new FieldMappingProjectUnreadableError({ cause });
    }
    return new FieldMappingFieldsUnreadableError({ cause });
  }
}
