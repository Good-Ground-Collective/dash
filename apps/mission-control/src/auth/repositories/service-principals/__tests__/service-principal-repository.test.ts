import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import {
  benchIds,
  BenchRecordsDatabase,
} from '#src/benches/__tests__/support/bench-records-database.ts';

const databaseUrl = inject('databaseUrl');
const storedServiceId = '00000000-0000-4000-8000-0000000000c1';
let store: BenchRecordsDatabase | undefined;

class StoredPrincipals {
  static open(): DrizzleServicePrincipalRepository {
    return new DrizzleServicePrincipalRepository({
      database: BenchRecordsDatabase.required(store).database,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await BenchRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_service_principal_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  if (store !== undefined) {
    await StoredPrincipals.open().remove({ id: storedServiceId });
  }
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleServicePrincipalRepository update',
  () => {
    it('renames the account and turns a bench into a service that no longer shows among benches', async () => {
      const { states } = BenchRecordsDatabase.required(store);

      const updated = await StoredPrincipals.open().update({
        id: benchIds.studioMac,
        change: {
          name: 'Artifact origin',
          description: 'Serves artifacts',
          hue: 'rose',
          scopes: ['artifact:serve'],
          benchId: null,
        },
      });

      expect(updated).toMatchObject({
        id: benchIds.studioMac,
        name: 'Artifact origin',
        description: 'Serves artifacts',
        hue: 'rose',
        scopes: ['artifact:serve'],
        benchId: null,
        agentName: null,
      });
      expect(await states.find({ benchId: 'studio-mac' })).toBeNull();
      expect(await states.list()).toMatchObject([{ benchId: 'other-mac' }]);
      expect(
        await StoredPrincipals.open().findByBench({ benchId: 'studio-mac' }),
      ).toBeNull();
    });

    it('answers null for an account that does not exist', async () => {
      const updated = await StoredPrincipals.open().update({
        id: '00000000-0000-4000-8000-0000000000ff',
        change: {
          name: 'Nobody',
          description: 'Nothing',
          hue: 'rose',
          scopes: [],
          benchId: null,
        },
      });

      expect(updated).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleServicePrincipalRepository create',
  () => {
    it('stores a service with neither a bench id nor an agent name, and refuses an account that is both', async () => {
      const record = {
        email: 'svc-origin@service.invalid',
        name: 'Artifact origin',
        ownerUserId: benchIds.owner,
        workspaceId: foundingWorkspaceId,
        description: 'Serves artifacts',
        hue: 'rose' as const,
        scopes: ['artifact:serve' as const],
      };

      const service = await StoredPrincipals.open().create({
        ...record,
        id: storedServiceId,
        benchId: null,
        agentName: null,
      });
      const both = StoredPrincipals.open().create({
        ...record,
        id: '00000000-0000-4000-8000-0000000000c2',
        email: 'svc-both@service.invalid',
        benchId: 'a-bench',
        agentName: 'an-agent',
      });

      expect(service).toMatchObject({ benchId: null, agentName: null });
      await expect(both).rejects.toThrow();
    });
  },
);
