import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { eq } from 'drizzle-orm';

import { connectionGithubProjectFollowTable } from '#src/connections/repositories/github-project-follows/github-project-follows-table.ts';
import { jiraSiteId } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { DrizzleFieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import { objectiveSyncTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

export const acme = {
  userId: adaId,
  workspaceId: foundingWorkspaceId,
  connectionId: ownedId,
  scopeNodeId: 'acme',
};
export const severity = { id: 'Severity', name: 'Severity' };
export const seenValues = {
  high: { scopeNodeId: 'acme', fieldId: severity.id, rawValue: 'High' },
};

/**
 * A migrated test database where Ada's acme connection follows two of acme's Projects and her
 * Jira site holds tickets of the NBND and FRT spaces.
 */
export class StoredFieldMappings {
  private store: ObjectiveRecordsDatabase | undefined;

  get database(): ObjectiveRecordsDatabase {
    return ObjectiveRecordsDatabase.required(this.store);
  }

  async open(props: { serverUrl: string | null; name: string }): Promise<void> {
    if (props.serverUrl !== null) {
      this.store = await ObjectiveRecordsDatabase.open({
        serverUrl: props.serverUrl,
        name: props.name,
      });
    }
  }

  async reset(): Promise<void> {
    if (this.store === undefined) {
      return;
    }
    await this.store.reset();
    await this.followProjects();
    await this.readJiraSite();
  }

  async close(): Promise<void> {
    await this.store?.close();
  }

  repository(): DrizzleFieldMappingRepository {
    return new DrizzleFieldMappingRepository({
      database: this.database.database,
    });
  }

  /** Ada maps acme’s priority to its Severity field. */
  async chooseSeverity(): Promise<void> {
    await this.repository().setChoice({
      ...acme,
      setting: 'field',
      kind: 'priority',
      field: severity,
    });
  }

  /** A read meets these values of acme’s Severity field. */
  async see(...rawValues: string[]): Promise<void> {
    await this.repository().recordSeen({
      connectionId: ownedId,
      values: rawValues.map((rawValue) => ({ ...seenValues.high, rawValue })),
    });
  }

  /**
   * What reads of each followed Project’s tickets resolve High to, asked by the Project’s owner.
   */
  async highByProject() {
    const fieldsOf = await new StoredFieldMappingResolver({
      fieldMappings: this.repository(),
    }).for({ connectionId: ownedId, provider: 'github' });
    const projects = await this.database.database.orm
      .select()
      .from(connectionGithubProjectFollowTable)
      .orderBy(connectionGithubProjectFollowTable.projectId);
    return projects.map(({ projectId, owner }) => [
      projectId,
      fieldsOf(owner).priorityField?.id,
      fieldsOf(owner).priorityOf('High'),
    ]);
  }

  /** Runs `act` while a read of the Jira site holds its stored read, as one does while storing. */
  async whileJiraSiteIsStoring(act: () => Promise<void>): Promise<void> {
    await this.database.database.orm.transaction(async (transaction) => {
      await transaction
        .select()
        .from(objectiveSyncTable)
        .where(eq(objectiveSyncTable.connectionId, jiraSiteId))
        .for('update');
      await act();
    });
  }

  private async followProjects(): Promise<void> {
    await this.database.database.orm
      .insert(connectionGithubProjectFollowTable)
      .values(
        ['PVT_north', 'PVT_south'].map((projectId, index) => ({
          connectionId: ownedId,
          projectId,
          number: index + 1,
          title: projectId,
          owner: 'acme',
        })),
      );
  }

  private async readJiraSite(): Promise<void> {
    const { epic, ticket } = ObjectivesFixtures;
    await this.database.addJiraSite({ id: jiraSiteId });
    await this.database.writer.replace({
      connectionId: jiraSiteId,
      records: TrackerRecords.from({
        initiatives: [],
        epics: [epic({ externalId: 'E1', initiativeIds: [] })],
        tickets: ['NBND-1', 'NBND-2', 'FRT-7'].map((key, position) =>
          ticket({
            externalId: key,
            epicId: 'E1',
            position,
            url: `https://acme.atlassian.net/browse/${key}`,
          }),
        ),
        activity: [],
        truncated: false,
      }),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
  }
}
