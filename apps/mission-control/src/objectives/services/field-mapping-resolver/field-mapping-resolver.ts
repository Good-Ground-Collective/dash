import type {
  FollowedWorkFieldMapping,
  Priority,
  TicketFieldIds,
  TrackerOwnerFields,
} from '@dash/integrations-core';
import { z } from 'zod';

import type {
  FieldChoice,
  MappedField,
  PlacedPriorityValue,
} from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import type { FieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

const jiraPriority: MappedField = {
  id: FieldMappingScopes.JIRA_PRIORITY_FIELD_ID,
  name: 'Priority',
};

/**
 * Which fields a read takes a ticket's priority and due date from. It answers for tickets only:
 * epic and initiative reads do not use it and keep their own reads (GitHub's Project "Priority"
 * and "Target date" fields, and Jira's own fields).
 */
export interface ScopeFields {
  /** Null on GitHub with no choice, where priority comes from the issue's `P1`–`P3` labels. */
  priorityField: MappedField | null;
  /** Null where a ticket has no due date: GitHub with no choice, or a space that turned it off. */
  dueDateField: MappedField | null;
  /** The priority a value of `priorityField`, or a label when that is null, stands for. */
  priorityOf(raw: string): Priority | null;
}

export interface FieldMappingResolver {
  /**
   * The connection's mapping as it stands, asked by a ticket's scope: its GitHub organization's
   * login or its Jira key prefix. Read inside `transaction` when one is given.
   */
  for(props: {
    connectionId: string;
    provider: string;
    transaction?: Transaction | undefined;
  }): Promise<(scopeNodeId: string) => ScopeFields>;
  /**
   * The names of the fields chosen for each organization or personal account of a GitHub
   * connection, by its login in lower case, which a read of it asks for.
   */
  githubFieldsOf(props: {
    connectionId: string;
  }): Promise<Record<string, TrackerOwnerFields>>;
  /** The fields chosen for each space of a Jira connection, which a read of it asks for. */
  jiraFieldsOf(props: {
    connectionId: string;
  }): Promise<FollowedWorkFieldMapping>;
}

const storedFieldMappingResolverPropsSchema = z.object({
  fieldMappings:
    z.custom<Pick<FieldMappingRepository, 'choicesOf' | 'prioritiesOf'>>(),
});

/**
 * Answers from the stored mapping. Each scope stands alone, whatever other scopes chose. With a
 * chosen priority field, a value has the priority of the row it is placed in, or none. With no
 * choice, GitHub priority comes from the issue's `P1`–`P3` labels and there is no due date. Jira
 * reads the system Priority and Due date, ranking the Priority by Dash's default rule
 * (`PriorityDefaults`), which also ranks Urgent, Critical and `P1`–`P3` prefixed names.
 */
export class StoredFieldMappingResolver implements FieldMappingResolver {
  private readonly fieldMappings: Pick<
    FieldMappingRepository,
    'choicesOf' | 'prioritiesOf'
  >;

  constructor(props: z.input<typeof storedFieldMappingResolverPropsSchema>) {
    this.fieldMappings =
      storedFieldMappingResolverPropsSchema.parse(props).fieldMappings;
  }

  async for(props: {
    connectionId: string;
    provider: string;
    transaction?: Transaction | undefined;
  }): Promise<(scopeNodeId: string) => ScopeFields> {
    const choices = await this.fieldMappings.choicesOf(props);
    const priorities = await this.fieldMappings.prioritiesOf(props);
    return (scopeNodeId) =>
      StoredFieldMappingResolver.scopeFields({
        provider: props.provider,
        scopeNodeId,
        choices,
        priorities,
      });
  }

  async githubFieldsOf(props: {
    connectionId: string;
  }): Promise<Record<string, TrackerOwnerFields>> {
    const byOwner: Record<string, TrackerOwnerFields> = {};
    for (const choice of await this.fieldMappings.choicesOf(props)) {
      const login = FieldMappingScopes.canonical(choice.scopeNodeId);
      const key = choice.kind === 'priority' ? 'priorityField' : 'dueDateField';
      byOwner[login] = { ...byOwner[login], [key]: choice.field.id };
    }
    return byOwner;
  }

  async jiraFieldsOf(props: {
    connectionId: string;
  }): Promise<FollowedWorkFieldMapping> {
    const bySpace: Record<string, TicketFieldIds> = {};
    for (const choice of await this.fieldMappings.choicesOf(props)) {
      const spaceKey = choice.scopeNodeId.toUpperCase();
      const { id } = choice.field;
      const chosen: TicketFieldIds =
        choice.kind === 'priority'
          ? { priorityFieldId: id }
          : {
              dueDateFieldId:
                id === FieldMappingScopes.NO_DUE_DATE.id ? null : id,
            };
      bySpace[spaceKey] = { ...bySpace[spaceKey], ...chosen };
    }
    return { bySpace };
  }

  private static dueDateField(props: {
    chosen: MappedField | undefined;
    isJira: boolean;
  }): MappedField | null {
    if (props.chosen?.id === FieldMappingScopes.NO_DUE_DATE.id) {
      return null;
    }
    const fallback = props.isJira
      ? FieldMappingScopes.JIRA_DUE_DATE_FIELD
      : null;
    return props.chosen ?? fallback;
  }

  private static scopeFields(props: {
    provider: string;
    scopeNodeId: string;
    choices: readonly FieldChoice[];
    priorities: readonly PlacedPriorityValue[];
  }): ScopeFields {
    const inScope = (row: { scopeNodeId: string }) =>
      FieldMappingScopes.isSame(row.scopeNodeId, props.scopeNodeId);
    const chosen = (kind: FieldChoice['kind']) =>
      props.choices.find((choice) => inScope(choice) && choice.kind === kind)
        ?.field;
    const isJira = FieldMappingScopes.isJiraSpace(props.provider);
    const priority = chosen('priority');
    const dueDateField = StoredFieldMappingResolver.dueDateField({
      chosen: chosen('due_date'),
      isJira,
    });

    if (priority === undefined) {
      return {
        priorityField: isJira ? jiraPriority : null,
        dueDateField,
        priorityOf: (raw) =>
          isJira ? PriorityDefaults.of(raw) : PriorityDefaults.ofLabel(raw),
      };
    }
    return {
      priorityField: priority,
      dueDateField,
      priorityOf: (raw) =>
        props.priorities.find(
          (row) =>
            inScope(row) && row.fieldId === priority.id && row.rawValue === raw,
        )?.priority ?? null,
    };
  }
}
