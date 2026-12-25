import { z } from 'zod';

import type { InMemoryGithubProjectFollowRepository } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import type { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import type {
  FieldChoice,
  FieldMapping,
  FieldMappingChange,
  FieldMappingKind,
  FieldMappingTarget,
  PriorityOverride,
  PriorityValue,
  SeenPriorityValue,
} from '#src/objectives/contracts/field-mapping.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import type { FieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';

type HeldValue = PriorityValue & { connectionId: string } & SeenPriorityValue;

const inMemoryFieldMappingsPropsSchema = z.object({
  records: z.custom<InMemoryObjectiveRecords>(),
  follows: z.custom<InMemoryGithubProjectFollowRepository>(),
});

/**
 * The mapping in memory, over the connections and stored tickets of `records` and the Projects of
 * `follows`.
 */
export class InMemoryFieldMappings implements FieldMappingRepository {
  private readonly choices = new Map<
    string,
    FieldChoice & { connectionId: string }
  >();
  private readonly values: HeldValue[] = [];
  private readonly props: z.output<typeof inMemoryFieldMappingsPropsSchema>;

  constructor(props: z.input<typeof inMemoryFieldMappingsPropsSchema>) {
    this.props = inMemoryFieldMappingsPropsSchema.parse(props);
  }

  async recordSeen(props: {
    connectionId: string;
    values: readonly SeenPriorityValue[];
  }): Promise<void> {
    for (const value of props.values) {
      const seen = { ...value, connectionId: props.connectionId };
      if (this.held(seen) === undefined) {
        this.values.push({
          ...seen,
          defaultPriority: PriorityDefaults.of(value.rawValue),
          overridePriority: null,
        });
      }
    }
  }

  async choicesOf(props: { connectionId: string }): Promise<FieldChoice[]> {
    return [...this.choices.values()].filter(
      ({ connectionId }) => connectionId === props.connectionId,
    );
  }

  async overridesOf(props: {
    connectionId: string;
  }): Promise<PriorityOverride[]> {
    return this.values.flatMap(
      ({ connectionId, scopeNodeId, fieldId, rawValue, overridePriority }) =>
        connectionId === props.connectionId && overridePriority !== null
          ? [{ scopeNodeId, fieldId, rawValue, priority: overridePriority }]
          : [],
    );
  }

  async listFor(props: { userId: string }): Promise<FieldMapping[]> {
    return this.props.records.targets
      .filter(({ connectedBy }) => connectedBy === props.userId)
      .flatMap(({ connectionId, provider, account }) =>
        this.scopesOf({ connectionId, provider }).map((scopeNodeId) => {
          const scope = { connectionId, scopeNodeId };
          const priorityField = this.chosen({ ...scope, kind: 'priority' });
          return {
            ...scope,
            provider,
            title: provider === 'jira' ? account.login : scopeNodeId,
            account: account.login,
            priorityField,
            dueDateField: this.chosen({ ...scope, kind: 'due_date' }),
            values: this.values
              .filter(
                (value) =>
                  value.connectionId === connectionId &&
                  value.scopeNodeId === scopeNodeId &&
                  value.fieldId === priorityField?.id,
              )
              .map(({ rawValue, defaultPriority, overridePriority }) => ({
                rawValue,
                defaultPriority,
                overridePriority,
              })),
          };
        }),
      );
  }

  async setChoice(
    props: Extract<FieldMappingChange, { setting: 'field' }> & {
      userId: string;
    },
  ): Promise<boolean> {
    if (!(await this.owns(props))) {
      return false;
    }
    const { connectionId, scopeNodeId, kind, field } = props;
    this.choices.set(InMemoryFieldMappings.key(props), {
      connectionId,
      scopeNodeId,
      kind,
      field,
    });
    return true;
  }

  async setValue(
    props: Extract<FieldMappingChange, { setting: 'value' }> & {
      userId: string;
    },
  ): Promise<boolean> {
    const value = this.held(props);
    if (!(await this.owns(props)) || value === undefined) {
      return false;
    }
    value.overridePriority = props.priority;
    return true;
  }

  async reset(
    props: FieldMappingTarget & { userId: string },
  ): Promise<boolean> {
    if (!(await this.owns(props))) {
      return false;
    }
    if (props.setting === 'field') {
      this.choices.delete(InMemoryFieldMappings.key(props));
      return true;
    }
    const value = this.held(props);
    if (value === undefined) {
      return false;
    }
    value.overridePriority = null;
    return true;
  }

  private async owns(props: {
    userId: string;
    connectionId: string;
    scopeNodeId: string;
  }): Promise<boolean> {
    const mappings = await this.listFor(props);
    return mappings.some(
      (mapping) =>
        mapping.connectionId === props.connectionId &&
        mapping.scopeNodeId === props.scopeNodeId,
    );
  }

  private scopesOf(props: {
    connectionId: string;
    provider: string;
  }): string[] {
    const tickets =
      this.props.records.syncs.get(props.connectionId)?.records.tickets ?? [];
    const scopes =
      props.provider === 'jira'
        ? tickets.flatMap(({ url }) => url.match(/\w+(?=-\d+$)/u) ?? [])
        : (this.props.follows.rows.get(props.connectionId) ?? []).map(
            ({ owner }) => owner,
          );
    return [...new Set(scopes)].toSorted((left, right) =>
      left.localeCompare(right),
    );
  }

  private chosen(props: {
    connectionId: string;
    scopeNodeId: string;
    kind: FieldMappingKind;
  }) {
    return this.choices.get(InMemoryFieldMappings.key(props))?.field ?? null;
  }

  private held(
    props: SeenPriorityValue & { connectionId: string },
  ): HeldValue | undefined {
    return this.values.find(
      (value) =>
        value.connectionId === props.connectionId &&
        value.scopeNodeId === props.scopeNodeId &&
        value.fieldId === props.fieldId &&
        value.rawValue === props.rawValue,
    );
  }

  private static key(props: {
    connectionId: string;
    scopeNodeId: string;
    kind: FieldMappingKind;
  }): string {
    return JSON.stringify([props.connectionId, props.scopeNodeId, props.kind]);
  }
}
