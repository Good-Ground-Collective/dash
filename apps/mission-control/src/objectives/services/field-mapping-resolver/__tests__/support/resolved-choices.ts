import type {
  FieldChoice,
  PriorityOverride,
} from '#src/objectives/contracts/field-mapping.ts';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';

/** A resolver over choices held in the test itself. */
export class ResolvedChoices {
  static choice(
    scopeNodeId: string,
    kind: FieldChoice['kind'],
    id: string,
  ): FieldChoice {
    return { scopeNodeId, kind, field: { id, name: id } };
  }

  static async jiraFields(choices: FieldChoice[]) {
    return new StoredFieldMappingResolver({
      fieldMappings: {
        choicesOf: async () => choices,
        overridesOf: async () => [],
      },
    }).jiraFieldsOf({ connectionId: 'c1' });
  }

  static async githubFields(choices: FieldChoice[]) {
    return new StoredFieldMappingResolver({
      fieldMappings: {
        choicesOf: async () => choices,
        overridesOf: async () => [],
      },
    }).githubFieldsOf({ connectionId: 'c1' });
  }

  static async resolve(props: {
    provider: 'github' | 'jira';
    choices?: FieldChoice[];
    overrides?: PriorityOverride[];
  }) {
    return new StoredFieldMappingResolver({
      fieldMappings: {
        choicesOf: async () => props.choices ?? [],
        overridesOf: async () => props.overrides ?? [],
      },
    }).for({ connectionId: 'c1', provider: props.provider });
  }
}
