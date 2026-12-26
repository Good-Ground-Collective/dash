import type { FieldMappingOwner } from '#src/objectives/contracts/field-mapping.ts';
import { z } from 'zod';

import type {
  FieldMappingChange,
  FieldMappings,
  FieldMappingTarget,
} from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingNotFoundError } from '#src/objectives/errors.ts';
import type { FieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import type { FieldMappingChangeAnnouncer } from '#src/objectives/services/field-mapping-change-announcer/field-mapping-change-announcer.ts';

/** How a person's GitHub organizations and Jira spaces map priority and due date. */
export interface FieldMappingSettings {
  list(props: FieldMappingOwner): Promise<FieldMappings>;
  /**
   * Chooses a field, or the priority a value stands for. Throws `FieldMappingNotFoundError` for a
   * scope or value that is not the person's in the workspace.
   */
  change(props: FieldMappingChange & FieldMappingOwner): Promise<FieldMappings>;
  /** Clears one choice. Throws as `change` does. */
  reset(props: FieldMappingTarget & FieldMappingOwner): Promise<FieldMappings>;
}

const storedFieldMappingSettingsPropsSchema = z.object({
  fieldMappings: z.custom<FieldMappingRepository>(),
  announcer: z.custom<FieldMappingChangeAnnouncer>(),
});

export class StoredFieldMappingSettings implements FieldMappingSettings {
  private readonly fieldMappings: FieldMappingRepository;
  private readonly announcer: FieldMappingChangeAnnouncer;

  constructor(props: z.input<typeof storedFieldMappingSettingsPropsSchema>) {
    const parsed = storedFieldMappingSettingsPropsSchema.parse(props);
    this.fieldMappings = parsed.fieldMappings;
    this.announcer = parsed.announcer;
  }

  async list(props: FieldMappingOwner): Promise<FieldMappings> {
    return { mappings: await this.fieldMappings.listFor(props) };
  }

  async change(
    props: FieldMappingChange & FieldMappingOwner,
  ): Promise<FieldMappings> {
    const changed =
      props.setting === 'field'
        ? await this.fieldMappings.setChoice(props)
        : await this.fieldMappings.setValue(props);
    return this.announceAndList({ ...props, changed });
  }

  async reset(
    props: FieldMappingTarget & FieldMappingOwner,
  ): Promise<FieldMappings> {
    const changed = await this.fieldMappings.reset(props);
    return this.announceAndList({ ...props, changed });
  }

  private async announceAndList(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
    scopeNodeId: string;
    changed: { workspaceId: string } | null;
  }): Promise<FieldMappings> {
    if (props.changed === null) {
      throw new FieldMappingNotFoundError({ scope: props.scopeNodeId });
    }
    this.announcer.announce({
      connectionId: props.connectionId,
      workspaceId: props.changed.workspaceId,
    });
    return this.list({
      userId: props.userId,
      workspaceId: props.workspaceId,
    });
  }
}
