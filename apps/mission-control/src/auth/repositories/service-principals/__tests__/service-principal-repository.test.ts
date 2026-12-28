import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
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

import { InMemoryServicePrincipalRepository } from '#src/auth/__tests__/support/in-memory-service-principals.ts';
import { ServiceAccountTakenError } from '#src/auth/errors.ts';
import {
  DrizzleServicePrincipalRepository,
  type ServicePrincipalRecord,
  type ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import {
  benchIds,
  BenchRecordsDatabase,
} from '#src/benches/__tests__/support/bench-records-database.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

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
      expect(
        await states.find({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
        }),
      ).toBeNull();
      expect(
        await states.list({ workspaceId: foundingWorkspaceId }),
      ).toMatchObject([{ benchId: 'other-mac' }]);
      expect(
        await StoredPrincipals.open().findByBench({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
        }),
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

describe.skipIf(databaseUrl === null)(
  'DrizzleServicePrincipalRepository account order',
  () => {
    it('lists accounts created at the same time by id', async () => {
      const { database } = BenchRecordsDatabase.required(store);
      const other = await new DrizzleWorkspaceRepository({ database }).create({
        name: 'Tied accounts',
        ownerUserId: benchIds.owner,
      });
      const records = ['one', 'two', 'three', 'four', 'five'].map((agentName) =>
        Records.of({ workspaceId: other.id, agentName }),
      );
      const ids = records.map(({ id }) => id).toSorted();
      for (const record of records.toSorted((a, b) =>
        b.id.localeCompare(a.id),
      )) {
        await StoredPrincipals.open().create(record);
      }
      await database.system
        .update(serviceProfileTable)
        .set({ createdAt: new Date('2026-01-01T00:00:00Z') })
        .where(eq(serviceProfileTable.workspaceId, other.id));

      const listed = await StoredPrincipals.open().listInWorkspace({
        workspaceId: other.id,
      });

      expect(listed.map(({ id }) => id)).toEqual(ids);
    });
  },
);

/** A repository, and the two workspaces its cases put accounts in. */
interface WorkspacedPrincipals {
  repository: ServicePrincipalRepository;
  here: string;
  there: string;
}

class Records {
  static of(props: {
    workspaceId: string;
    benchId?: string | null;
    agentName?: string | null;
  }): ServicePrincipalRecord {
    const id = crypto.randomUUID();
    return {
      id,
      email: `svc-${id}@service.invalid`,
      name: 'An account',
      ownerUserId: benchIds.owner,
      workspaceId: props.workspaceId,
      benchId: props.benchId ?? null,
      agentName: props.agentName ?? null,
      description: 'A test account',
      hue: 'neutral',
      scopes: [],
    };
  }
}

/** What both repositories keep to, over whatever `open` answers. */
class WorkspaceCases {
  static run(open: () => Promise<WorkspacedPrincipals>): void {
    it('lists one workspace’s accounts, oldest first', async () => {
      const { repository, here, there } = await open();
      const first = await repository.create(
        Records.of({ workspaceId: there, agentName: 'first' }),
      );
      await repository.create(
        Records.of({ workspaceId: here, agentName: 'other' }),
      );
      const second = await repository.create(
        Records.of({ workspaceId: there, agentName: 'second' }),
      );

      await expect(
        repository.listInWorkspace({ workspaceId: there }),
      ).resolves.toEqual([first, second]);
    });

    it('takes the same bench id and agent name in two workspaces, and finds each bench in its own', async () => {
      const { repository, here, there } = await open();
      const benchId = 'shared-name';
      const mine = await repository.create(
        Records.of({ workspaceId: here, benchId }),
      );
      const theirs = await repository.create(
        Records.of({ workspaceId: there, benchId }),
      );
      await repository.create(
        Records.of({ workspaceId: here, agentName: 'reviewer' }),
      );
      await repository.create(
        Records.of({ workspaceId: there, agentName: 'reviewer' }),
      );

      await expect(
        repository.findByBench({ workspaceId: here, benchId }),
      ).resolves.toEqual(mine);
      await expect(
        repository.findByBench({ workspaceId: there, benchId }),
      ).resolves.toEqual(theirs);
    });

    it.each([{ benchId: 'taken-mac' }, { agentName: 'taken-agent' }])(
      'refuses %o twice in one workspace',
      async (identifier) => {
        const { repository, there } = await open();
        await repository.create(
          Records.of({ workspaceId: there, ...identifier }),
        );

        await expect(
          repository.create(Records.of({ workspaceId: there, ...identifier })),
        ).rejects.toBeInstanceOf(ServiceAccountTakenError);
      },
    );
  }
}

describe('InMemoryServicePrincipalRepository across workspaces', () => {
  WorkspaceCases.run(async () => ({
    repository: new InMemoryServicePrincipalRepository(),
    here: foundingWorkspaceId,
    there: '00000000-0000-4000-8000-00000000000c',
  }));
});

describe.skipIf(databaseUrl === null)(
  'DrizzleServicePrincipalRepository across workspaces',
  () => {
    WorkspaceCases.run(async () => {
      const { database } = BenchRecordsDatabase.required(store);
      const other = await new DrizzleWorkspaceRepository({ database }).create({
        name: 'Another workspace',
        ownerUserId: benchIds.owner,
      });
      return {
        repository: StoredPrincipals.open(),
        here: foundingWorkspaceId,
        there: other.id,
      };
    });
  },
);
