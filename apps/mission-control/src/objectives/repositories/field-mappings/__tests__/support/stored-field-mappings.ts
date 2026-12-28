import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

import { connectionGithubProjectFollowTable } from '#src/connections/repositories/github-project-follows/github-project-follows-table.ts';
import { jiraSiteId } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { DrizzleFieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import { DrizzleTrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import { TrackerPriorityRestaging } from '#src/objectives/repositories/tracker-mappings/tracker-priority-restaging.ts';
import type { MappedField } from '#src/objectives/contracts/field-mapping.ts';
import type { Priority } from '@dash/integrations-core';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

export const acme = 'github:acme';
export const nbndKey = 'jira:acme.atlassian.net/NBND';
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

  /** acme’s priority is mapped to its Severity field. */
  async chooseSeverity(): Promise<void> {
    await this.choose(acme, severity);
  }

  /** Maps the scope’s priority to `field`, as a member of the founding workspace would. */
  async choose(scopeKey: string, field: MappedField): Promise<void> {
    const { mappings, mappingId } = await this.mappingOf(scopeKey);
    await mappings.setPriorityField({
      workspaceId: foundingWorkspaceId,
      mappingId,
      field,
    });
  }

  /** Replaces one P row of the scope and restages its stored tickets, as a change does. */
  async setRow(
    scopeKey: string,
    priority: Priority,
    values: string[],
  ): Promise<void> {
    const { mappings, mappingId } = await this.mappingOf(scopeKey);
    await mappings.setPriority({
      workspaceId: foundingWorkspaceId,
      mappingId,
      priority,
      values,
    });
    await this.database.database.system.transaction(async (transaction) => {
      await TrackerPriorityRestaging.restage({ transaction, mappingId });
    });
  }

  /** A read meets these values of acme’s Severity field. */
  async see(...rawValues: string[]): Promise<void> {
    await this.repository().recordSeen({
      workspaceId: foundingWorkspaceId,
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
    }).for({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      provider: 'github',
    });
    const projects = await this.database.database.system
      .select()
      .from(connectionGithubProjectFollowTable)
      .orderBy(connectionGithubProjectFollowTable.projectId);
    return projects.map(({ projectId, owner }) => [
      projectId,
      fieldsOf(owner).priorityField?.id,
      fieldsOf(owner).priorityOf('High'),
    ]);
  }

  private async mappingOf(scopeKey: string) {
    const mappings = new DrizzleTrackerMappingRepository({
      database: this.database.database,
    });
    const { id } = await mappings.findOrCreate({
      workspaceId: foundingWorkspaceId,
      provider: scopeKey === acme ? 'github' : 'jira',
      scopeKey,
    });
    return { mappings, mappingId: id };
  }

  private async followProjects(): Promise<void> {
    await this.database.database.system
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
      workspaceId: foundingWorkspaceId,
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
