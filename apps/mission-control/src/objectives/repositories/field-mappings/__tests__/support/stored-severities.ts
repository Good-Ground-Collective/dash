import { jiraSiteId } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import {
  adaId,
  fixedNow,
  ObjectivesFixtures,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  nbnd,
  type StoredFieldMappings,
} from '#src/objectives/repositories/field-mappings/__tests__/support/stored-field-mappings.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

const severity = { id: 'customfield_1', name: 'Severity' };

export const sevOne = {
  ...nbnd,
  setting: 'value' as const,
  fieldId: severity.id,
  rawValue: 'Sev 1',
};

/** Stored tickets of the Jira site that hold values of a Severity field. */
export class StoredSeverities {
  private readonly stored: StoredFieldMappings;

  constructor(props: { stored: StoredFieldMappings }) {
    this.stored = props.stored;
  }

  /** A read of NBND and FRT tickets holding Severity values, and NBND's values recorded. */
  async read(): Promise<void> {
    const { epic, ticket } = ObjectivesFixtures;
    const values = [
      ['NBND-1', 'Sev 1'],
      ['NBND-2', 'Sev 2'],
      ['FRT-7', 'Sev 1'],
    ];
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
          }),
        ),
        activity: [],
        truncated: false,
      }),
      truncated: false,
      droppedKeys: [],
      syncedAt: new Date(fixedNow.getTime() + 1000),
    });
    await this.stored.repository().recordSeen({
      connectionId: jiraSiteId,
      values: ['Sev 1', 'Sev 2'].map((rawValue) => ({
        scopeNodeId: 'NBND',
        fieldId: severity.id,
        rawValue,
      })),
    });
  }

  async choose(): Promise<void> {
    await this.stored.repository().setChoice({
      ...nbnd,
      setting: 'field',
      kind: 'priority',
      field: severity,
    });
  }

  /** Each stored ticket of the site with its priority, raw value and due date. */
  async tickets() {
    const site = (
      await this.stored.database.reader.recordsFor({ connectedBy: adaId })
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
}
