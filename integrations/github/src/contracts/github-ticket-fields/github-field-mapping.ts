import {
  type TrackerOwnerFields,
  trackerQuerySchema,
} from '@dash/integrations-core';
import type { z } from 'zod';

const githubFieldMappingPropsSchema = trackerQuerySchema.pick({
  fieldMapping: true,
});

/** The fields each organization or personal account mapped, found by its login. */
export class GithubFieldMapping {
  private readonly byOwner: ReadonlyMap<string, TrackerOwnerFields>;

  constructor(props: z.input<typeof githubFieldMappingPropsSchema>) {
    const { fieldMapping } = githubFieldMappingPropsSchema.parse(props);
    this.byOwner = new Map(
      Object.entries(fieldMapping ?? {})
        .filter(
          ([, fields]) =>
            fields.priorityField !== undefined ||
            fields.dueDateField !== undefined,
        )
        .map(([login, fields]) => [login.toLowerCase(), fields]),
    );
  }

  /** Undefined when the owner mapped nothing. */
  of(ownerLogin: string | null): TrackerOwnerFields | undefined {
    return ownerLogin === null
      ? undefined
      : this.byOwner.get(ownerLogin.toLowerCase());
  }

  /** The variables the mapped queries take; a field that isn't mapped is not selected. */
  static variablesOf(fields: TrackerOwnerFields) {
    return {
      priorityField: fields.priorityField ?? '',
      dueField: fields.dueDateField ?? '',
      withPriority: fields.priorityField !== undefined,
      withDue: fields.dueDateField !== undefined,
    };
  }
}
