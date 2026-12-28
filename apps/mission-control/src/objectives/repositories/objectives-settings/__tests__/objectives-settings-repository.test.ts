import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ObjectivesFilter } from '#src/objectives/contracts/objectives-settings.ts';
import { DrizzleObjectivesSettingsRepository } from '#src/objectives/repositories/objectives-settings/objectives-settings-repository.ts';
import { userObjectivesSettingTable } from '#src/objectives/repositories/objectives-settings/objectives-settings-table.ts';

const databaseUrl = inject('databaseUrl');
let store: ObjectiveRecordsDatabase | undefined;

const noChoice = { show: [], priority: [], due: [], source: [] };

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objectives_settings_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

class Stored {
  static settings(): DrizzleObjectivesSettingsRepository {
    return new DrizzleObjectivesSettingsRepository({
      database: ObjectiveRecordsDatabase.required(store).database,
    });
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectivesSettingsRepository',
  () => {
    it('reads the default filter for a person who never chose', async () => {
      expect(await Stored.settings().filter({ userId: adaId })).toEqual(
        noChoice,
      );
    });

    it('replaces the filter on each save and keeps each person’s apart', async () => {
      const repository = Stored.settings();
      await repository.setFilter({
        userId: adaId,
        filter: { ...noChoice, show: ['parked'], priority: ['P1'] },
      });
      const second: ObjectivesFilter = {
        ...noChoice,
        due: ['week'],
        source: ['jira'],
      };
      await repository.setFilter({ userId: adaId, filter: second });

      expect(await repository.filter({ userId: adaId })).toEqual(second);
      expect(await repository.filter({ userId: graceId })).toEqual(noChoice);
    });

    it('reads values it does not know as no choice', async () => {
      await ObjectiveRecordsDatabase.required(store)
        .database.system.insert(userObjectivesSettingTable)
        .values({
          userId: adaId,
          show: ['archived', 'done'],
          priority: ['P9'],
        });

      expect(await Stored.settings().filter({ userId: adaId })).toEqual({
        ...noChoice,
        show: ['done'],
      });
    });

    it('is removed with the person', async () => {
      const repository = Stored.settings();
      await repository.setFilter({
        userId: adaId,
        filter: { ...noChoice, show: ['done'] },
      });

      await ObjectiveRecordsDatabase.required(store).reset();

      expect(await repository.filter({ userId: adaId })).toEqual(noChoice);
    });
  },
);
