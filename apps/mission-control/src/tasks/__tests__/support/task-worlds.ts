import { afterAll, beforeAll, beforeEach, describe, inject } from 'vitest';

import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';

/** Runs the same behavioural cases against the in-memory repositories and, when `DASH_TEST_DATABASE_URL` is set, the Postgres ones. */
export class TaskWorlds {
  static behaves(props: {
    databaseName: string;
    cases: (world: () => TaskWorld) => void;
    databaseCases?: (database: () => TasksDatabase) => void;
  }): void {
    describe('task repositories in memory', () => {
      let world = new InMemoryTaskWorld();
      beforeEach(() => {
        world = new InMemoryTaskWorld();
      });
      props.cases(() => world);
    });

    const databaseUrl = inject('databaseUrl');
    describe.skipIf(databaseUrl === null)(
      'task repositories in Postgres',
      () => {
        let store: TasksDatabase | undefined;
        beforeAll(async () => {
          if (databaseUrl !== null) {
            store = await TasksDatabase.open({
              serverUrl: databaseUrl,
              name: props.databaseName,
            });
          }
        });
        beforeEach(async () => {
          await store?.reset();
        });
        afterAll(async () => {
          await store?.close();
        });
        const required = (): TasksDatabase => {
          if (store === undefined) {
            throw new TypeError(
              'Set DASH_TEST_DATABASE_URL to run these tests',
            );
          }
          return store;
        };
        props.cases(required);
        props.databaseCases?.(required);
      },
    );
  }
}
