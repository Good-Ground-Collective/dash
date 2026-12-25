import type { TrackerOwnerFields } from '@dash/integrations-core';

/** What a ticket's Project item says under the mapped priority and due date fields. */
export interface GithubItemFields {
  /** Null when no priority field is mapped or the Project has no field of that name. */
  priority: { field: string; raw: string | null } | null;
  dueDate: string | null;
}

export class GithubItemFieldReading {
  static of(props: {
    mapped: TrackerOwnerFields;
    hasPriorityField: boolean;
    priorityRaw: string | null;
    dueDate: string | null;
  }): GithubItemFields {
    const field = props.mapped.priorityField;
    return {
      priority:
        field === undefined || !props.hasPriorityField
          ? null
          : { field, raw: props.priorityRaw },
      dueDate: props.dueDate,
    };
  }
}
