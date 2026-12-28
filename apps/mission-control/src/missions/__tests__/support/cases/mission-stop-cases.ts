import { expect, it } from 'vitest';

import { MissionStopFixtures } from '#src/missions/__tests__/support/mission-stop-fixtures.ts';
import type { TestClock } from '#src/missions/__tests__/support/test-clock.ts';
import { missionIds } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import type { MissionStopRepository } from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Twenty minutes after the fixtures' default request, well inside the expiry bound. */
export const missionStopCasesNow = '2026-12-05T10:30:00.000Z';

const deskKey = {
  workspaceId: foundingWorkspaceId,
  principalId: missionIds.deskBench,
};

/** One stop repository under test, and how to start each test from an empty store. */
export interface MissionStopRepositorySubject {
  label: string;
  skip: boolean;
  repository(): MissionStopRepository;
  /** The clock the repository judges expiry by. */
  clock(): TestClock;
  reset(): Promise<void>;
}

/** Queuing stops per key and session, handing them to the key's forwarder, and marking them delivered. */
export class MissionStopCases {
  static define(subject: MissionStopRepositorySubject): void {
    MissionStopCases.storesFirstRequest(subject);
    MissionStopCases.answersPendingRequest(subject);
    MissionStopCases.queuesAgainAfterDelivery(subject);
    MissionStopCases.keepsKeysAndSessionsApart(subject);
    MissionStopCases.claimsOnlyKeysPending(subject);
    MissionStopCases.marksOnlyKeysPending(subject);
    MissionStopCases.readsLatestForSession(subject);
  }

  private static case(
    title: string,
    subject: MissionStopRepositorySubject,
    body: (repository: () => MissionStopRepository) => Promise<void>,
  ): void {
    it.skipIf(subject.skip)(`${subject.label}: ${title}`, async () => {
      await subject.reset();
      subject.clock().set(missionStopCasesNow);
      await body(() => subject.repository());
    });
  }

  private static storesFirstRequest(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopCases.case(
      'stores the first request for a session as pending',
      subject,
      async (repository) => {
        const stop = MissionStopFixtures.stop();

        const result = await repository().request({
          workspaceId: foundingWorkspaceId,
          stop,
        });

        expect(result).toEqual({
          kind: 'requested',
          stop: { ...stop, deliveredAt: null, expiredAt: null },
        });
      },
    );
  }

  private static answersPendingRequest(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopCases.case(
      'answers the pending request instead of storing a second',
      subject,
      async (repository) => {
        const first = MissionStopFixtures.stop();
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: first,
        });

        const second = await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: MissionStopFixtures.stop({
            requestedAt: '2026-12-05T10:20:00.000Z',
          }),
        });

        expect(second).toEqual({
          kind: 'pending',
          stop: { ...first, deliveredAt: null, expiredAt: null },
        });
        expect(await repository().claimPending(deskKey)).toEqual([
          { ...first, deliveredAt: null, expiredAt: null },
        ]);
      },
    );
  }

  private static queuesAgainAfterDelivery(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopCases.case(
      'queues a new request once the pending one is delivered',
      subject,
      async (repository) => {
        const first = MissionStopFixtures.stop();
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: first,
        });
        await repository().markDelivered(deskKey, [first.id]);
        const again = MissionStopFixtures.stop({
          requestedAt: '2026-12-05T10:20:00.000Z',
        });

        const result = await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: again,
        });

        expect(result.kind).toBe('requested');
        expect(result.stop.id).toBe(again.id);
      },
    );
  }

  private static keepsKeysAndSessionsApart(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopCases.case(
      'keeps one pending request per key and session',
      subject,
      async (repository) => {
        const results = await Promise.all(
          [
            MissionStopFixtures.stop(),
            MissionStopFixtures.stop({ sessionId: 'other-session' }),
            MissionStopFixtures.stop({ reportedBy: missionIds.spareBench }),
          ].map(async (stop) =>
            repository().request({
              workspaceId: foundingWorkspaceId,
              stop,
            }),
          ),
        );

        expect(results.map(({ kind }) => kind)).toEqual([
          'requested',
          'requested',
          'requested',
        ]);
      },
    );
  }

  private static claimsOnlyKeysPending(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopCases.case(
      'hands a key only its pending stops, oldest first, until they are delivered',
      subject,
      async (repository) => {
        const newer = MissionStopFixtures.stop({
          sessionId: 'later-session',
          requestedAt: '2026-12-05T11:00:00.000Z',
        });
        const older = MissionStopFixtures.stop();
        const delivered = MissionStopFixtures.stop({
          sessionId: 'done-session',
        });
        for (const stop of [
          newer,
          older,
          delivered,
          MissionStopFixtures.stop({ reportedBy: missionIds.graceBench }),
        ]) {
          await repository().request({
            workspaceId: foundingWorkspaceId,
            stop,
          });
        }
        await repository().markDelivered(deskKey, [delivered.id]);

        const first = await repository().claimPending(deskKey);
        const again = await repository().claimPending(deskKey);

        expect(first.map(({ id }) => id)).toEqual([older.id, newer.id]);
        expect(again).toEqual(first);
      },
    );
  }

  private static marksOnlyKeysPending(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopCases.case(
      'marks only the key’s pending stops delivered and ignores the rest',
      subject,
      async (repository) => {
        const own = MissionStopFixtures.stop();
        const others = MissionStopFixtures.stop({
          reportedBy: missionIds.graceBench,
          requestedByUserId: missionIds.grace,
        });
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: own,
        });
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: others,
        });
        const unknown = '00000000-0000-4000-8000-0000000000ff';

        const result = await repository().markDelivered(deskKey, [
          own.id,
          others.id,
          unknown,
        ]);
        const repeated = await repository().markDelivered(deskKey, [own.id]);

        expect(result.delivered.map(({ id }) => id)).toEqual([own.id]);
        expect(result.delivered[0]?.deliveredAt).toBeInstanceOf(Date);
        expect(result.ignoredIds).toEqual([others.id, unknown]);
        expect(repeated).toEqual({ delivered: [], ignoredIds: [own.id] });
        expect(await repository().claimPending(deskKey)).toEqual([]);
        expect(
          await repository().claimPending({
            workspaceId: foundingWorkspaceId,
            principalId: missionIds.graceBench,
          }),
        ).toHaveLength(1);
      },
    );
  }

  private static readsLatestForSession(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopCases.case(
      'reads the newest stop for a key and session, delivered or not',
      subject,
      async (repository) => {
        const session = {
          workspaceId: foundingWorkspaceId,
          reportedBy: missionIds.deskBench,
          sessionId: MissionStopFixtures.stop().sessionId,
        };
        expect(await repository().latestFor(session)).toBeNull();

        const first = MissionStopFixtures.stop();
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: first,
        });
        await repository().markDelivered(deskKey, [first.id]);
        const delivered = await repository().latestFor(session);
        const second = MissionStopFixtures.stop({
          requestedAt: '2026-12-05T10:30:00.000Z',
        });
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: second,
        });

        expect(delivered?.id).toBe(first.id);
        expect(delivered?.deliveredAt).toBeInstanceOf(Date);
        expect(await repository().latestFor(session)).toEqual({
          ...second,
          deliveredAt: null,
          expiredAt: null,
        });
        expect(
          await repository().latestFor({
            ...session,
            reportedBy: missionIds.spareBench,
          }),
        ).toBeNull();
      },
    );
  }
}
