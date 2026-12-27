import { z } from 'zod';

import { jiraSiteId } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import {
  jiraSeverity,
  nbnd,
} from '#src/objectives/__tests__/support/field-mappings/jira-severity.ts';
import {
  fixedNow,
  ObjectivesFixtures,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { StoredFieldMappings } from '#src/objectives/repositories/field-mappings/__tests__/support/stored-field-mappings.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const storedSeveritiesPropsSchema = z.object({
  stored: z.custom<StoredFieldMappings>(),
});

const readPropsSchema = z.object({
  held: z.object({ fieldId: z.string(), rawValue: z.string() }).optional(),
});

export const sevOne = {
  ...nbnd,
  setting: 'value' as const,
  fieldId: jiraSeverity.id,
  rawValue: 'Sev 1',
};

/** Stored tickets of the Jira site that hold values of a Severity field. */
export class StoredSeverities {
  private readonly stored: StoredFieldMappings;
  private values: string[] = [];

  constructor(props: z.input<typeof storedSeveritiesPropsSchema>) {
    this.stored = storedSeveritiesPropsSchema.parse(props).stored;
  }

  /**
   * A read of NBND and FRT tickets holding Severity values, and NBND's values recorded. With
   * `held`, every ticket holds that one value of that field instead.
   */
  async read(props: z.input<typeof readPropsSchema> = {}): Promise<void> {
    const { held } = readPropsSchema.parse(props);
    const { epic, ticket } = ObjectivesFixtures;
    const fieldId = held?.fieldId ?? jiraSeverity.id;
    const values = [
      ['NBND-1', 'Sev 1'],
      ['NBND-2', 'Sev 2'],
      ['FRT-7', 'Sev 1'],
      ['NBND-3', 'Urgent'],
    ].map(([key = '', rawValue = '']) => [key, held?.rawValue ?? rawValue]);

    await this.stored.database.writer.replace({
      connectionId: jiraSiteId,
      records: TrackerRecords.from({
        initiatives: [],
        epics: [epic({ externalId: 'E1', initiativeIds: [] })],
        tickets: values.map(([key = '', priorityRaw = ''], position) =>
          ticket({
            externalId: key,
            epicId: 'E1',
            position,
            url: `https://acme.atlassian.net/browse/${key}`,
            dueDate: '2026-12-31',
            priorityRaw,
            priorityFieldId: fieldId,
          }),
        ),
        activity: [],
        truncated: false,
      }),
      truncated: false,
      droppedKeys: [],
      syncedAt: new Date(fixedNow.getTime() + 1000),
    });

    this.values = [...new Set(values.map(([, rawValue = '']) => rawValue))];
    await this.see(fieldId);
  }

  /**
   * Ada maps NBND's priority to `field`, the Severity field unless another is given, and the next
   * read meets the values the tickets hold.
   */
  async choose(field = jiraSeverity): Promise<void> {
    await this.stored.repository().setChoice({
      ...nbnd,
      setting: 'field',
      kind: 'priority',
      field,
    });
    await this.see(field.id);
  }

  /** The priority of each stored ticket of the site, in the order of `tickets`. */
  async priorities() {
    return (await this.tickets()).map(([, priority]) => priority);
  }

  /** Each stored ticket of the site with its priority, raw value and due date. */
  async tickets() {
    const site = (
      await this.stored.database.reader.recordsFor({
        workspaceId: foundingWorkspaceId,
      })
    ).find(({ connectionId }) => connectionId === jiraSiteId);
    return (site?.records.tickets ?? [])
      .toSorted((left, right) => left.position - right.position)
      .map(({ nodeId, priority, priorityRaw, dueDate }) => [
        nodeId,
        priority,
        priorityRaw,
        dueDate,
      ]);
  }

  private async see(fieldId: string): Promise<void> {
    await this.stored.repository().recordSeen({
      connectionId: jiraSiteId,
      values: this.values.map((rawValue) => ({
        scopeNodeId: nbnd.scopeNodeId,
        fieldId,
        rawValue,
      })),
    });
  }
}
