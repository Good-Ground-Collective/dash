import type {
  FieldChoice,
  PlacedPriorityValue,
} from '#src/objectives/contracts/field-mapping.ts';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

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
        prioritiesOf: async () => [],
      },
    }).jiraFieldsOf({ workspaceId: foundingWorkspaceId, connectionId: 'c1' });
  }

  static async githubFields(choices: FieldChoice[]) {
    return new StoredFieldMappingResolver({
      fieldMappings: {
        choicesOf: async () => choices,
        prioritiesOf: async () => [],
      },
    }).githubFieldsOf({ workspaceId: foundingWorkspaceId, connectionId: 'c1' });
  }

  static async resolve(props: {
    provider: 'github' | 'jira';
    choices?: FieldChoice[];
    priorities?: PlacedPriorityValue[];
  }) {
    return new StoredFieldMappingResolver({
      fieldMappings: {
        choicesOf: async () => props.choices ?? [],
        prioritiesOf: async () => props.priorities ?? [],
      },
    }).for({
      workspaceId: foundingWorkspaceId,
      connectionId: 'c1',
      provider: props.provider,
    });
  }
}
