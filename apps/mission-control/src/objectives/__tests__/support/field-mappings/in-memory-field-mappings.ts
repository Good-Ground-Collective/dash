import type {
  FieldChoice,
  FieldMappingKind,
  MappedField,
  PlacedPriorityValue,
  SeenPriorityValue,
} from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import type { FieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import type { Priority } from '@dash/integrations-core';

interface Scoped {
  connectionId: string;
  scopeNodeId: string;
}

type HeldValue = SeenPriorityValue & {
  connectionId: string;
  priority: Priority | null;
};

/** The mapping in memory, one connection at a time. */
export class InMemoryFieldMappings implements FieldMappingRepository {
  private readonly choices = new Map<
    string,
    FieldChoice & { connectionId: string }
  >();
  private readonly values: HeldValue[] = [];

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
          priority: PriorityDefaults.of(value.rawValue),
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
      const { scopeNodeId, fieldId, rawValue, priority } = value;
      return value.connectionId !== props.connectionId || priority === null
        ? []
        : [{ scopeNodeId, fieldId, rawValue, priority }];
    });
  }

  choose(props: Scoped & { kind: FieldMappingKind; field: MappedField }): void {
    const { connectionId, scopeNodeId, kind, field } = props;
    const key = JSON.stringify([
      connectionId,
      FieldMappingScopes.canonical(scopeNodeId),
      kind,
    ]);
    this.choices.set(key, { connectionId, scopeNodeId, kind, field });
  }

  /** Moves a value a read has met into the P row. */
  place(
    props: SeenPriorityValue & { connectionId: string; priority: Priority },
  ): void {
    const value = this.held(props);
    if (value !== undefined) {
      value.priority = props.priority;
    }
  }

  /** The priority field's values the scope's reads have met. */
  seenValues(props: Scoped): string[] {
    return this.values
      .filter(
        (value) =>
          value.connectionId === props.connectionId &&
          FieldMappingScopes.isSame(value.scopeNodeId, props.scopeNodeId),
      )
      .map(({ rawValue }) => rawValue);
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
}
