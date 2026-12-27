import type {
  FollowedWorkFieldMapping,
  TicketFieldIds,
} from '@dash/integrations-core';
import { z } from 'zod';

import { jiraSearchFields } from '#src/contracts/jira-search-queries.ts';
import type { JiraIssue } from '#src/contracts/jira-search-response.ts';

const priorityFieldId = 'priority';
const dueDateFieldId = 'duedate';

const dateFieldSchema = z.iso
  .date()
  .nullable()
  .catch(null)
  .describe(
    'A custom date field sends the day alone. Anything else reads as no date.',
  );

const choiceFieldSchema = z
  .union([
    z.object({ value: z.string().min(1) }).transform(({ value }) => value),
    z.object({ name: z.string().min(1) }).transform(({ name }) => name),
  ])
  .nullable()
  .catch(null)
  .describe(
    'A select field sends an option’s `value`, and a priority-like field a `name`.',
  );

/** A ticket's priority value and due date, taken from the fields its space mapped. */
export interface JiraMappedValues {
  priorityFieldId: string;
  priorityRaw: string | null;
  dueDate: string | null;
}

/** Reads the fields each space takes its tickets' priority and due date from. */
export class JiraMappedFieldReader {
  /** The mapped fields of every space that a search doesn't already ask for. */
  static searchFields(mapping: FollowedWorkFieldMapping): string[] {
    const mapped = Object.values(mapping.bySpace)
      .flatMap((ids) => [ids.priorityFieldId, ids.dueDateFieldId])
      .filter((id) => id !== undefined && id !== null);
    const asked = new Set<string>(jiraSearchFields);
    return [...new Set(mapped)].filter((id) => !asked.has(id));
  }

  /** A space with nothing mapped reads the system Priority and Due date. A null one reads none. */
  static read(props: {
    issue: JiraIssue;
    mapping: FollowedWorkFieldMapping;
  }): JiraMappedValues {
    const { issue } = props;
    const spaceKey = issue.key.slice(0, issue.key.lastIndexOf('-'));
    const ids: TicketFieldIds = props.mapping.bySpace[spaceKey] ?? {};
    const priority = ids.priorityFieldId ?? priorityFieldId;
    const due =
      ids.dueDateFieldId === undefined ? dueDateFieldId : ids.dueDateFieldId;

    return {
      priorityFieldId: priority,
      priorityRaw:
        priority === priorityFieldId
          ? (issue.fields.priority?.name ?? null)
          : choiceFieldSchema.parse(issue.fields.customFields[priority]),
      dueDate: JiraMappedFieldReader.dueDate({ issue, fieldId: due }),
    };
  }

  private static dueDate(props: {
    issue: JiraIssue;
    fieldId: string | null;
  }): string | null {
    const { issue, fieldId } = props;
    if (fieldId === null) {
      return null;
    }
    return fieldId === dueDateFieldId
      ? issue.fields.dueDate
      : dateFieldSchema.parse(issue.fields.customFields[fieldId]);
  }
}
