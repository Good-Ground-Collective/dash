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

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  benchAccountIds,
  BenchConfigsDatabase,
} from '#src/benches/__tests__/support/bench-configs-database.ts';
import { benchConfigTable } from '#src/benches/repositories/bench-configs/bench-configs-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: BenchConfigsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await BenchConfigsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_bench_config_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleBenchConfigRepository', () => {
  it('holds nothing for a bench that has stored nothing, so it has the defaults', async () => {
    const { configs } = BenchConfigsDatabase.required(store);

    const found = await configs.findAll({
      workspaceId: foundingWorkspaceId,
      principalIds: [benchAccountIds.studioMac, benchAccountIds.otherMac],
    });

    expect(found).toEqual([]);
    expect(
      await configs.findAll({
        workspaceId: foundingWorkspaceId,
        principalIds: [],
      }),
    ).toEqual([]);
  });

  it('keeps a bench’s overrides apart from every other bench’s', async () => {
    const { configs } = BenchConfigsDatabase.required(store);
    await configs.saveOverrides({
      workspaceId: foundingWorkspaceId,
      principalId: benchAccountIds.studioMac,
      overrides: {
        added: ['htop'],
        removed: ['docker'],
        samplingIntervalSeconds: 5,
      },
    });

    const found = await configs.findAll({
      workspaceId: foundingWorkspaceId,
      principalIds: [benchAccountIds.studioMac, benchAccountIds.otherMac],
    });

    expect(found).toEqual([
      {
        principalId: benchAccountIds.studioMac,
        os: null,
        overrides: {
          added: ['htop'],
          removed: ['docker'],
          samplingIntervalSeconds: 5,
        },
      },
    ]);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleBenchConfigRepository parts',
  () => {
    it('keeps the OS when overrides change and the overrides when the OS changes', async () => {
      const { configs } = BenchConfigsDatabase.required(store);
      const principalId = benchAccountIds.studioMac;
      const overrides = {
        added: ['htop'],
        removed: [],
        samplingIntervalSeconds: null,
      };

      await configs.recordOs({
        workspaceId: foundingWorkspaceId,
        principalId,
        os: 'darwin',
      });
      await configs.saveOverrides({
        workspaceId: foundingWorkspaceId,
        principalId,
        overrides,
      });
      await configs.recordOs({
        workspaceId: foundingWorkspaceId,
        principalId,
        os: 'linux',
      });

      expect(
        await configs.findAll({
          workspaceId: foundingWorkspaceId,
          principalIds: [principalId],
        }),
      ).toEqual([{ principalId, os: 'linux', overrides }]);
    });
  },
);

describe('DrizzleBenchConfigRepository OS', () => {
  it('writes the OS only when it differs from the one kept', async () => {
    const { configs, database } = BenchConfigsDatabase.required(store);
    const principalId = benchAccountIds.studioMac;
    await configs.recordOs({
      workspaceId: foundingWorkspaceId,
      principalId,
      os: 'darwin',
    });
    const updatedAt = async (): Promise<number | undefined> => {
      const [row] = await database.system
        .select({ at: benchConfigTable.updatedAt })
        .from(benchConfigTable)
        .where(eq(benchConfigTable.principalId, principalId));
      return row?.at.getTime();
    };
    const first = await updatedAt();

    await configs.recordOs({
      workspaceId: foundingWorkspaceId,
      principalId,
      os: 'darwin',
    });
    const unchanged = await updatedAt();
    await configs.recordOs({
      workspaceId: foundingWorkspaceId,
      principalId,
      os: 'linux',
    });
    const changed = await updatedAt();

    expect(unchanged).toBe(first);
    expect(changed).toBeGreaterThan(first ?? 0);
  });

  it('deletes a bench’s config with its account', async () => {
    const { configs, database } = BenchConfigsDatabase.required(store);
    await configs.recordOs({
      workspaceId: foundingWorkspaceId,
      principalId: benchAccountIds.studioMac,
      os: 'darwin',
    });
    await configs.recordOs({
      workspaceId: foundingWorkspaceId,
      principalId: benchAccountIds.otherMac,
      os: 'linux',
    });

    await database.system
      .delete(userTable)
      .where(eq(userTable.id, benchAccountIds.studioMac));

    expect(await BenchConfigsDatabase.required(store).storedIds()).toEqual([
      benchAccountIds.otherMac,
    ]);
  });
});
