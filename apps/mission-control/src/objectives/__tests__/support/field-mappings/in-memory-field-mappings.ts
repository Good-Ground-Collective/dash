import type { FieldMappingOwner } from '#src/objectives/contracts/field-mapping.ts';
import { z } from 'zod';

import type { InMemoryGithubProjectFollowRepository } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import type { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import type {
  FieldChoice,
  FieldMapping,
  FieldMappingChange,
  FieldMappingKind,
  FieldMappingTarget,
  PlacedPriorityValue,
  PriorityValue,
  SeenPriorityValue,
} from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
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
  /** The site address of each Jira connection that has a credential. */
  readonly sites = new Map<string, string>();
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
      const seen = {
        ...value,
        scopeNodeId: FieldMappingScopes.canonical(value.scopeNodeId),
        connectionId: props.connectionId,
      };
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

  async prioritiesOf(props: {
    connectionId: string;
  }): Promise<PlacedPriorityValue[]> {
    return this.values.flatMap((value) => {
      const { scopeNodeId, fieldId, rawValue } = value;
      const chosen = value.overridePriority ?? value.defaultPriority;
      return value.connectionId !== props.connectionId ||
        chosen === null ||
        chosen === 'none'
        ? []
        : [{ scopeNodeId, fieldId, rawValue, priority: chosen }];
    });
  }

  async listFor(props: FieldMappingOwner): Promise<FieldMapping[]> {
    return this.props.records.targets
      .filter(
        ({ connectedBy, workspaceId }) =>
          connectedBy === props.userId && workspaceId === props.workspaceId,
      )
      .flatMap(({ connectionId, provider, account }) =>
        this.scopesOf({ connectionId, provider }).map((scopeNodeId) => {
          const scope = { connectionId, scopeNodeId };
          const priorityField = this.chosen({ ...scope, kind: 'priority' });
          return {
            ...scope,
            provider,
            title:
              provider === 'jira'
                ? (this.sites.get(connectionId) ?? account.login)
                : scopeNodeId,
            account: account.login,
            priorityField,
            dueDateField: this.chosen({ ...scope, kind: 'due_date' }),
            values: this.values
              .filter(
                (value) =>
                  value.connectionId === connectionId &&
                  FieldMappingScopes.isSame(value.scopeNodeId, scopeNodeId) &&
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
    props: Extract<FieldMappingChange, { setting: 'field' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null> {
    const scopeNodeId = await this.listedScope(props);
    if (scopeNodeId === undefined) {
      return null;
    }
    const { connectionId, kind, field } = props;
    this.choices.set(
      InMemoryFieldMappings.key({ connectionId, scopeNodeId, kind }),
      { connectionId, scopeNodeId, kind, field },
    );
    return this.connectionOf(connectionId);
  }

  async setValue(
    props: Extract<FieldMappingChange, { setting: 'value' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null> {
    const value = this.held(props);
    if (
      (await this.listedScope(props)) === undefined ||
      value === undefined ||
      !this.isOfChosenField(props)
    ) {
      return null;
    }
    value.overridePriority = props.priority;
    return this.connectionOf(props.connectionId);
  }

  async reset(
    props: FieldMappingTarget & FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null> {
    const scopeNodeId = await this.listedScope(props);
    if (scopeNodeId === undefined) {
      return null;
    }
    if (props.setting === 'field') {
      this.choices.delete(InMemoryFieldMappings.key({ ...props, scopeNodeId }));
      return this.connectionOf(props.connectionId);
    }
    const value = this.held(props);
    if (value === undefined || !this.isOfChosenField(props)) {
      return null;
    }
    value.overridePriority = null;
    return this.connectionOf(props.connectionId);
  }

  private connectionOf(connectionId: string): { workspaceId: string } | null {
    const target = this.props.records.targets.find(
      (held) => held.connectionId === connectionId,
    );
    return target === undefined ? null : { workspaceId: target.workspaceId };
  }

  private isOfChosenField(props: SeenPriorityValue & { connectionId: string }) {
    return this.chosen({ ...props, kind: 'priority' })?.id === props.fieldId;
  }

  /** The person's scope as it is listed, however `scopeNodeId` spells it. */
  private async listedScope(
    props: FieldMappingOwner & { connectionId: string; scopeNodeId: string },
  ): Promise<string | undefined> {
    const mappings = await this.listFor(props);
    return mappings.find(
      (mapping) =>
        mapping.connectionId === props.connectionId &&
        FieldMappingScopes.isSame(mapping.scopeNodeId, props.scopeNodeId),
    )?.scopeNodeId;
  }

  private scopesOf(props: {
    connectionId: string;
    provider: string;
  }): string[] {
    const tickets =
      this.props.records.syncs.get(props.connectionId)?.records.tickets ?? [];
    const scopes =
      props.provider === 'jira'
        ? tickets.flatMap(
            ({ url }) =>
              /\/browse\/(?<key>\w+)-\d+/u.exec(url)?.groups?.['key'] ?? [],
          )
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
    const choice = [...this.choices.values()].find(
      (held) =>
        held.connectionId === props.connectionId &&
        held.kind === props.kind &&
        FieldMappingScopes.isSame(held.scopeNodeId, props.scopeNodeId),
    );
    return choice?.field ?? null;
  }

  private held(
    props: SeenPriorityValue & { connectionId: string },
  ): HeldValue | undefined {
    return this.values.find(
      (value) =>
        value.connectionId === props.connectionId &&
        FieldMappingScopes.isSame(value.scopeNodeId, props.scopeNodeId) &&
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
