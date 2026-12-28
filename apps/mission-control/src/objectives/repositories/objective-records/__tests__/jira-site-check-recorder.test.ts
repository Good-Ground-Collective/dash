import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const siteId = '10000000-0000-4000-8000-0000000000a1';
const firstRead = new Date('2099-01-01T10:00:00Z');
const secondRead = new Date('2099-01-01T10:15:00Z');
let store: ObjectiveRecordsDatabase | undefined;

class JiraSiteChecks {
  static async checkedAt(): Promise<string | undefined> {
    const [row] = await ObjectiveRecordsDatabase.required(store)
      .database.system.select({
        checkedAt: connectionJiraCredentialTable.checkedAt,
      })
      .from(connectionJiraCredentialTable)
      .where(eq(connectionJiraCredentialTable.connectionId, siteId));
    return row?.checkedAt.toISOString();
  }

  static read(syncedAt: Date) {
    return ObjectiveRecordsDatabase.required(store).writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: siteId,
      records: InMemoryObjectiveRecords.empty(),
      truncated: false,
      droppedKeys: [],
      syncedAt,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_record_jira_checks',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordWriter Jira site checks',
  () => {
    it('moves a site’s checked time to its latest good read', async () => {
      await ObjectiveRecordsDatabase.required(store).addJiraSite({
        id: siteId,
      });

      await JiraSiteChecks.read(firstRead);
      expect(await JiraSiteChecks.checkedAt()).toBe(firstRead.toISOString());

      await JiraSiteChecks.read(secondRead);
      expect(await JiraSiteChecks.checkedAt()).toBe(secondRead.toISOString());
    });

    it('never moves the checked time backwards', async () => {
      await ObjectiveRecordsDatabase.required(store).addJiraSite({
        id: siteId,
      });
      await JiraSiteChecks.read(secondRead);

      await JiraSiteChecks.read(firstRead);

      expect(await JiraSiteChecks.checkedAt()).toBe(secondRead.toISOString());
    });
  },
);
