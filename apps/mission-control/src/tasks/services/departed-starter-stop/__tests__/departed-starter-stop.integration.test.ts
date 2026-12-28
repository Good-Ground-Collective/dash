import { describe, expect, inject, it } from 'vitest';

import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { DrizzleMissionTaskRepository } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';
import { DepartedStarterStopHarness } from '#src/tasks/__tests__/support/departures/departed-starter-stop-harness.ts';
import { DepartureStoppingTaskSweep } from '#src/tasks/services/task-sweep/departure-stopping-task-sweep.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

describe.skipIf(databaseUrl === null)(
  'stopping the tasks of departed people in Postgres',
  () => {
    const harness = DepartedStarterStopHarness.use(
      'dash_test_departed_starter_stop',
    );
    const { now, departure } = harness;

    it('cancels what is queued or resumable and asks what a bench holds to stop, leaving others alone', async () => {
      const held = await TaskQueueing.claimed(harness.store, { now });
      const heldChat = await TaskQueueing.claimed(harness.store, {
        now,
        kind: 'chat',
        benchId: taskIds.spareBench,
      });
      const queued = await TaskQueueing.queue(harness.store);
      const chat = await harness.resumable(
        await TaskQueueing.queue(harness.store, { kind: 'chat' }),
      );
      const colleagues = await TaskQueueing.queue(harness.store, {
        ownerUserId: taskIds.grace,
        benchId: taskIds.graceBench,
      });
      await harness.store.leaveWorkspace(taskIds.ada);

      await expect(harness.stopping().stop({ now, departure })).resolves.toBe(
        2,
      );

      for (const task of [queued, chat]) {
        await expect(harness.stored(task)).resolves.toMatchObject({
          state: 'cancelled',
          failureReason: 'credentials_revoked',
        });
      }
      for (const task of [held, heldChat]) {
        await expect(harness.stored(task)).resolves.toMatchObject({
          state: 'running',
          cancelRequestedAt: now,
          credentialsRevokedAt: now,
          failureReason: 'credentials_revoked',
        });
      }
      await expect(harness.stored(colleagues)).resolves.toMatchObject({
        state: 'queued',
        cancelRequestedAt: null,
      });
      expect(harness.announced.toSorted()).toEqual(
        [queued.id, chat.id].toSorted(),
      );

      await expect(
        harness.stopping().stop({ now: TaskFixtures.after(90), departure }),
      ).resolves.toBe(0);
      await expect(harness.stored(held)).resolves.toMatchObject({
        cancelRequestedAt: now,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'what a stopped task records, in Postgres',
  () => {
    const harness = DepartedStarterStopHarness.use(
      'dash_test_departed_starter_stop',
    );
    const { now, departure } = harness;

    it('records credentials_revoked on a held run the sweep ends for its silent bench', async () => {
      const held = await TaskQueueing.claimed(harness.store, { now });
      await harness.store.leaveWorkspace(taskIds.ada);
      await harness.stopping().stop({ now, departure });

      await harness.store.tasks.failBySweep({
        taskId: held.id,
        reason: 'bench_lost',
        state: 'failed',
        now: TaskFixtures.after(600),
      });

      await expect(harness.stored(held)).resolves.toMatchObject({
        state: 'cancelled',
        failureReason: 'credentials_revoked',
      });
    });

    it('records no revocation when a person cancels their own work', async () => {
      const queued = await TaskQueueing.queue(harness.store);

      await harness.store.tasks.cancelQueued({
        workspaceId: queued.workspaceId,
        taskId: queued.id,
        now,
      });

      await expect(harness.stored(queued)).resolves.toMatchObject({
        state: 'cancelled',
        failureReason: null,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'stopping the missions of departed people in Postgres',
  () => {
    const harness = DepartedStarterStopHarness.use(
      'dash_test_departed_starter_stop',
    );
    const { now, departure } = harness;

    it.each(['queued', 'resumable', 'running'] as const)(
      'stops a %s mission as a member stopping it does',
      async (state) => {
        const started = await new DrizzleMissionTaskRepository({
          database: harness.store.database,
        }).start(MissionFixtures.newMission());
        if (started.kind !== 'started') {
          throw new TypeError(`The start came to ${started.kind}`);
        }
        const { id: taskId } = started.task;
        if (state === 'resumable') {
          await harness.resumable(started.task);
        }
        if (state === 'running') {
          await harness.store.tasks.claim({
            workspaceId: foundingWorkspaceId,
            benchId: taskIds.deskBench,
            taskId,
            now,
          });
        }
        await harness.store.leaveWorkspace(taskIds.ada);

        await harness.stopping().stop({ now, departure });

        const mission = await harness.stored(started.task);
        expect(mission.state).toBe(
          state === 'running' ? 'running' : 'cancelled',
        );
        expect(mission.stopRequestedAt).toBeInstanceOf(Date);
        expect(mission.failureReason).toBe('credentials_revoked');
      },
    );
  },
);

describe.skipIf(databaseUrl === null)(
  'catching up on departures in Postgres',
  () => {
    const harness = DepartedStarterStopHarness.use(
      'dash_test_departed_starter_stop',
    );
    const { now, departure } = harness;

    it('changes nothing for someone who is still a member', async () => {
      const queued = await TaskQueueing.queue(harness.store);

      await expect(harness.stopping().stop({ now, departure })).resolves.toBe(
        0,
      );

      await expect(harness.stored(queued)).resolves.toMatchObject({
        state: 'queued',
      });
    });

    it('is caught up by the task sweep when the departure was missed', async () => {
      const queued = await TaskQueueing.queue(harness.store);
      await harness.store.leaveWorkspace(taskIds.ada);
      const sweep = new DepartureStoppingTaskSweep({
        departures: harness.stopping(),
        sweep: { run: async () => 0 },
      });

      await expect(sweep.run({ now })).resolves.toBe(1);

      await expect(harness.stored(queued)).resolves.toMatchObject({
        state: 'cancelled',
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'work a departed person did not start, in Postgres',
  () => {
    const harness = DepartedStarterStopHarness.use(
      'dash_test_departed_starter_stop',
    );
    const { now, departure } = harness;

    it.each(['at the departure', 'in the sweep'] as const)(
      'is left running or queued %s, on their bench or naming them as author',
      async (when) => {
        const grace = { ownerUserId: taskIds.grace };
        const heldOnTheirBench = await TaskQueueing.claimed(harness.store, {
          ...grace,
          now,
        });
        const queuedOnTheirBench = await TaskQueueing.queue(harness.store, {
          ...grace,
          benchId: taskIds.deskBench,
        });
        const askedByThem = await TaskQueueing.queue(harness.store, {
          ...grace,
          authorUserId: taskIds.ada,
          benchId: taskIds.graceBench,
        });
        const startedByThem = await TaskQueueing.queue(harness.store, {
          authorUserId: taskIds.grace,
          benchId: taskIds.graceBench,
        });
        await harness.store.leaveWorkspace(taskIds.ada);
        const sweep = new DepartureStoppingTaskSweep({
          departures: harness.stopping(),
          sweep: { run: async () => 0 },
        });

        const ended =
          when === 'in the sweep'
            ? await sweep.run({ now })
            : await harness.stopping().stop({ now, departure });

        expect(ended).toBe(1);
        expect(harness.announced).toEqual([startedByThem.id]);
        await expect(harness.stored(heldOnTheirBench)).resolves.toMatchObject({
          state: 'running',
          cancelRequestedAt: null,
        });
        for (const task of [queuedOnTheirBench, askedByThem]) {
          await expect(harness.stored(task)).resolves.toMatchObject({
            state: 'queued',
            cancelRequestedAt: null,
          });
        }
      },
    );
  },
);
