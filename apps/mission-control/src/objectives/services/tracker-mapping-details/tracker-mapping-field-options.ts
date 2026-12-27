import type { MappableField } from '@dash/integrations-core';
import { z } from 'zod';

import type { TrackerScope } from '#src/objectives/definitions/tracker-scopes/tracker-scopes.ts';
import {
  FieldMappingConnectionNotFoundError,
  FieldMappingFieldsUnreadableError,
  FieldMappingProjectsTokenError,
  FieldMappingProjectUnreadableError,
  FieldMappingRateLimitedError,
  FieldMappingScopeNotFoundError,
  FieldMappingTrackerRefusedError,
  ObjectiveJiraCredentialsUnreadableError,
} from '#src/objectives/errors.ts';
import type { FieldMappingFields } from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';

export interface TrackerFieldOptions {
  fields: MappableField[];
  /** Why the tracker's fields could not be listed. Null when they were, or nothing lists them. */
  fieldsError: string | null;
}

/** The fields a scope's priority and due date can be mapped to. */
export interface TrackerMappingFieldOptions {
  of(props: {
    userId: string;
    workspaceId: string;
    scope: TrackerScope;
    connectionIds: readonly string[];
  }): Promise<TrackerFieldOptions>;
}

/** The connection is not one to list through, so the next one is asked. */
const passedOver = [
  FieldMappingConnectionNotFoundError,
  FieldMappingScopeNotFoundError,
];

const unreadable = [
  FieldMappingFieldsUnreadableError,
  FieldMappingProjectsTokenError,
  FieldMappingProjectUnreadableError,
  FieldMappingRateLimitedError,
  FieldMappingTrackerRefusedError,
  ObjectiveJiraCredentialsUnreadableError,
];

const connectedTrackerMappingFieldOptionsPropsSchema = z.object({
  fields: z.custom<FieldMappingFields>(),
});

/**
 * Asks the tracker through the first of the scope's connections that can list its fields. A
 * Jira site lists them only for the person who added it, whose token it would use. A tracker
 * that fails is reported beside the mapping, which still shows.
 */
export class ConnectedTrackerMappingFieldOptions implements TrackerMappingFieldOptions {
  private readonly fields: FieldMappingFields;

  constructor(
    props: z.input<typeof connectedTrackerMappingFieldOptionsPropsSchema>,
  ) {
    this.fields =
      connectedTrackerMappingFieldOptionsPropsSchema.parse(props).fields;
  }

  async of(props: {
    userId: string;
    workspaceId: string;
    scope: TrackerScope;
    connectionIds: readonly string[];
  }): Promise<TrackerFieldOptions> {
    const { userId, workspaceId, scope } = props;
    const scopeNodeId =
      scope.provider === 'github' ? scope.login : scope.spaceKey;

    for (const connectionId of props.connectionIds) {
      try {
        const fields = await this.fields.list({
          userId,
          workspaceId,
          connectionId,
          scopeNodeId,
        });
        return { fields: [...fields], fieldsError: null };
      } catch (error) {
        if (passedOver.some((kind) => error instanceof kind)) {
          continue;
        }
        const failure = unreadable.find((kind) => error instanceof kind);
        if (failure === undefined || !(error instanceof Error)) {
          throw error;
        }
        return { fields: [], fieldsError: error.message };
      }
    }
    return { fields: [], fieldsError: null };
  }
}
