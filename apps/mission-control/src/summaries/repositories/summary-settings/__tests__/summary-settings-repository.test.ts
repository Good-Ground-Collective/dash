import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { SummariesDatabase } from '#src/summaries/__tests__/support/summaries-database.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const databaseUrl = inject('databaseUrl');
let store: SummariesDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await SummariesDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_summary_settings',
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
  'DrizzleSummarySettingsRepository',
  () => {
    it('has summaries off for a person who never chose', async () => {
      const { settings } = SummariesDatabase.required(store);

      await expect(settings.enabled({ userId: adaId })).resolves.toBe(false);
    });

    it('keeps each person’s latest choice apart from the others', async () => {
      const { settings } = SummariesDatabase.required(store);

      await settings.setEnabled({ userId: adaId, enabled: true });
      await settings.setEnabled({ userId: graceId, enabled: true });
      await settings.setEnabled({ userId: graceId, enabled: false });

      await expect(settings.enabled({ userId: adaId })).resolves.toBe(true);
      await expect(settings.enabled({ userId: graceId })).resolves.toBe(false);
    });
  },
);
