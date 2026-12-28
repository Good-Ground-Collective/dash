import { expect, it } from 'vitest';

import {
  missionStopCasesNow,
  type MissionStopRepositorySubject,
} from '#src/missions/__tests__/support/cases/mission-stop-cases.ts';
import { missionIds } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionStopFixtures } from '#src/missions/__tests__/support/mission-stop-fixtures.ts';
import type { MissionStopRepository } from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';
import { missionStopExpiryMilliseconds } from '#src/missions/contracts/mission-stop.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Stops that wait past the expiry bound stop being handed out, stop blocking new requests, and are reported as expired. */
export class MissionStopExpiryCases {
  static define(subject: MissionStopRepositorySubject): void {
    MissionStopExpiryCases.leavesOutExpiredStops(subject);
    MissionStopExpiryCases.fetchesFreshStopPastStaleOnes(subject);
    MissionStopExpiryCases.requestsAgainAfterExpiry(subject);
    MissionStopExpiryCases.reportsExpiryOnlyWhileUndelivered(subject);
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

  private static leavesOutExpiredStops(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopExpiryCases.case(
      'stops handing a pending stop to its key once it is past the expiry bound',
      subject,
      async (repository) => {
        const stop = MissionStopFixtures.stop();
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: stop,
        });
        subject
          .clock()
          .advance(missionStopExpiryMilliseconds - 20 * 60 * 1000 - 1);
        const before = await repository().claimPending({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
        });

        subject.clock().advance(1);
        const after = await repository().claimPending({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
        });

        expect(before.map(({ id }) => id)).toEqual([stop.id]);
        expect(after).toEqual([]);
      },
    );
  }

  private static fetchesFreshStopPastStaleOnes(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopExpiryCases.case(
      'hands over a fresh stop when a hundred stale ones are waiting for the same key',
      subject,
      async (repository) => {
        for (let index = 0; index < 100; index += 1) {
          await repository().request({
            workspaceId: foundingWorkspaceId,
            stop: MissionStopFixtures.stop({
              sessionId: `ended-session-${index}`,
            }),
          });
        }
        subject.clock().advance(missionStopExpiryMilliseconds);
        const fresh = MissionStopFixtures.stop({
          sessionId: 'live-session',
          requestedAt: subject.clock().now().toISOString(),
        });
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: fresh,
        });

        const claimed = await repository().claimPending({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
        });

        expect(claimed.map(({ id }) => id)).toEqual([fresh.id]);
      },
    );
  }

  private static requestsAgainAfterExpiry(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopExpiryCases.case(
      'queues a new request for a session whose earlier stop expired',
      subject,
      async (repository) => {
        const expired = MissionStopFixtures.stop();
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: expired,
        });
        subject.clock().advance(missionStopExpiryMilliseconds);
        const again = MissionStopFixtures.stop({
          requestedAt: subject.clock().now().toISOString(),
        });

        const result = await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: again,
        });
        const latest = await repository().latestFor({
          workspaceId: foundingWorkspaceId,
          reportedBy: missionIds.deskBench,
          sessionId: again.sessionId,
        });

        expect(result.kind).toBe('requested');
        expect(latest).toEqual({
          ...again,
          deliveredAt: null,
          expiredAt: null,
        });
        expect(
          (
            await repository().claimPending({
              workspaceId: foundingWorkspaceId,
              principalId: missionIds.deskBench,
            })
          ).map(({ id }) => id),
        ).toEqual([again.id]);
      },
    );
  }

  private static reportsExpiryOnlyWhileUndelivered(
    subject: MissionStopRepositorySubject,
  ): void {
    MissionStopExpiryCases.case(
      'reports an undelivered stop past the bound as expired, and a delivered one never',
      subject,
      async (repository) => {
        const stop = MissionStopFixtures.stop();
        const other = MissionStopFixtures.stop({ sessionId: 'other-session' });
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: stop,
        });
        await repository().request({
          workspaceId: foundingWorkspaceId,
          stop: other,
        });
        await repository().markDelivered(
          {
            workspaceId: foundingWorkspaceId,
            principalId: missionIds.deskBench,
          },
          [other.id],
        );
        const session = (sessionId: string) => ({
          reportedBy: missionIds.deskBench,
          sessionId,
        });
        const pending = await repository().latestFor({
          workspaceId: foundingWorkspaceId,
          ...session(stop.sessionId),
        });

        subject.clock().advance(missionStopExpiryMilliseconds);
        const expired = await repository().latestFor({
          workspaceId: foundingWorkspaceId,
          ...session(stop.sessionId),
        });
        const delivered = await repository().latestFor({
          workspaceId: foundingWorkspaceId,
          ...session(other.sessionId),
        });

        expect(pending?.expiredAt).toBeNull();
        expect(expired?.deliveredAt).toBeNull();
        expect(expired?.expiredAt).toEqual(
          new Date(stop.requestedAt.getTime() + missionStopExpiryMilliseconds),
        );
        expect(delivered?.expiredAt).toBeNull();
      },
    );
  }
}
