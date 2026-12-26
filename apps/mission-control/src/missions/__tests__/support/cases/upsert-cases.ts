import { expect } from 'vitest';

import {
  MissionStatusCaseSuite,
  type MissionStatusRepositorySubject,
} from '#src/missions/__tests__/support/cases/mission-status-case-suite.ts';
import {
  missionIds,
  MissionStatusFixtures,
} from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import type { MissionStatusKey } from '#src/missions/contracts/mission-status-record.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const epicKey: MissionStatusKey = {
  workspaceId: foundingWorkspaceId,
  repository: 'example/widgets',
  scopeKind: 'epic',
  scopeId: '662',
};

/** Keeping the latest snapshot per workspace, repository and scope. */
export class UpsertCases {
  static define(subject: MissionStatusRepositorySubject): void {
    UpsertCases.storesFirstReport(subject);
    UpsertCases.replacesWithNewerReport(subject);
    UpsertCases.keepsNewerOverOlder(subject);
    UpsertCases.ignoresRepeatedReport(subject);
    UpsertCases.keepsScopesApart(subject);
    UpsertCases.keepsWorkspacesApart(subject);
    UpsertCases.storesMissingRepositoryAsEmpty(subject);
  }

  private static storesFirstReport(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'stores the first report for a scope with its whole envelope',
      subject,
      async (repository) => {
        const message = MissionStatusFixtures.message();

        const result = await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
          message,
        });

        expect(result.kind).toBe('stored');
        expect(await repository().find(epicKey)).toMatchObject({
          ...epicKey,
          reportedBy: missionIds.deskBench,
          sessionId: MissionStatusFixtures.SESSION,
          harness: 'claude-code',
          message,
          emittedAt: new Date('2026-12-05T10:00:00Z'),
        });
      },
    );
  }

  private static replacesWithNewerReport(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'replaces the kept report with a newer one from any of the workspace’s keys',
      subject,
      async (repository) => {
        await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
          message: MissionStatusFixtures.message(),
        });
        const newer = MissionStatusFixtures.message({
          emittedAt: '2026-12-05T10:05:00Z',
          title: 'Renamed',
        });

        const result = await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.spareBench,
          message: newer,
        });

        expect(result.kind).toBe('stored');
        expect(await repository().find(epicKey)).toMatchObject({
          reportedBy: missionIds.spareBench,
          message: newer,
          emittedAt: new Date('2026-12-05T10:05:00Z'),
        });
      },
    );
  }

  private static keepsNewerOverOlder(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'keeps the newer report when an older one arrives after it',
      subject,
      async (repository) => {
        const newer = MissionStatusFixtures.message({
          emittedAt: '2026-12-05T10:05:00Z',
        });
        await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
          message: newer,
        });

        const result = await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.spareBench,
          message: MissionStatusFixtures.message(),
        });

        expect(result).toEqual({ kind: 'unchanged' });
        expect(await repository().find(epicKey)).toMatchObject({
          reportedBy: missionIds.deskBench,
          message: newer,
        });
      },
    );
  }

  private static ignoresRepeatedReport(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'changes nothing for a report emitted at the same time as the kept one',
      subject,
      async (repository) => {
        const message = MissionStatusFixtures.message();
        const first = await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
          message,
        });

        const repeated = await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
          message,
        });

        expect(repeated).toEqual({ kind: 'unchanged' });
        expect(first.kind).toBe('stored');
        const kept = await repository().find(epicKey);
        expect(kept?.receivedAt).toEqual(
          first.kind === 'stored' ? first.status.receivedAt : null,
        );
      },
    );
  }

  private static keepsScopesApart(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'keeps one report per repository and scope',
      subject,
      async (repository) => {
        const epic = MissionStatusFixtures.message();
        const otherEpic = MissionStatusFixtures.message({ scopeId: '700' });
        const otherRepository = MissionStatusFixtures.message({
          repository: 'example/gadgets',
        });
        for (const message of [epic, otherEpic, otherRepository]) {
          await repository().upsert({
            workspaceId: foundingWorkspaceId,
            principalId: missionIds.deskBench,
            message,
          });
        }

        expect((await repository().find(epicKey))?.message).toEqual(epic);
        expect(
          (await repository().find({ ...epicKey, scopeId: '700' }))?.message,
        ).toEqual(otherEpic);
        expect(
          (
            await repository().find({
              ...epicKey,
              repository: 'example/gadgets',
            })
          )?.message,
        ).toEqual(otherRepository);
        expect(
          await repository().find({ ...epicKey, scopeKind: 'initiative' }),
        ).toBeNull();
      },
    );
  }

  private static keepsWorkspacesApart(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'keeps each workspace’s report for the same scope apart',
      subject,
      async (repository) => {
        const ada = MissionStatusFixtures.message({
          emittedAt: '2026-12-05T10:05:00Z',
        });
        const grace = MissionStatusFixtures.message();
        await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
          message: ada,
        });

        const result = await repository().upsert({
          workspaceId: missionIds.otherWorkspace,
          principalId: missionIds.elsewhereBench,
          message: grace,
        });

        expect(result.kind).toBe('stored');
        expect((await repository().find(epicKey))?.message).toEqual(ada);
        expect(
          (
            await repository().find({
              ...epicKey,
              workspaceId: missionIds.otherWorkspace,
            })
          )?.message,
        ).toEqual(grace);
      },
    );
  }

  private static storesMissingRepositoryAsEmpty(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'keeps a report without a repository under an empty repository, one per scope',
      subject,
      async (repository) => {
        await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
          message: MissionStatusFixtures.message({ repository: null }),
        });
        const newer = MissionStatusFixtures.message({
          repository: null,
          emittedAt: '2026-12-05T10:05:00Z',
        });

        const result = await repository().upsert({
          workspaceId: foundingWorkspaceId,
          principalId: missionIds.deskBench,
          message: newer,
        });

        expect(result.kind).toBe('stored');
        expect(
          await repository().find({ ...epicKey, repository: '' }),
        ).toMatchObject({ repository: '', message: newer });
      },
    );
  }
}
