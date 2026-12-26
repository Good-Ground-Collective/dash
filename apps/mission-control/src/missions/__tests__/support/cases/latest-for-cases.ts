import { expect } from 'vitest';

import {
  MissionStatusCaseSuite,
  type MissionStatusRepositorySubject,
} from '#src/missions/__tests__/support/cases/mission-status-case-suite.ts';
import {
  missionIds,
  MissionStatusFixtures,
} from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import type { MissionStatusRepository } from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Finding a workspace's newest snapshot of a scope by repository or by repository owner. */
export class LatestForCases {
  static define(subject: MissionStatusRepositorySubject): void {
    LatestForCases.findsByRepository(subject);
    LatestForCases.findsByOwnerNewestFirst(subject);
    LatestForCases.findsAnyRepository(subject);
    LatestForCases.ignoresOtherWorkspacesAndScopes(subject);
  }

  private static async keep(props: {
    repository: MissionStatusRepository;
    workspaceId?: string;
    principalId?: string;
    changes: Parameters<typeof MissionStatusFixtures.message>[0];
  }): Promise<void> {
    await props.repository.upsert({
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      principalId: props.principalId ?? missionIds.deskBench,
      message: MissionStatusFixtures.message(props.changes),
    });
  }

  private static findsByRepository(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'finds a snapshot by repository without regard to case',
      subject,
      async (repository) => {
        await LatestForCases.keep({
          repository: repository(),
          changes: { repository: 'example/widgets' },
        });
        await LatestForCases.keep({
          repository: repository(),
          changes: { repository: 'example/gadgets' },
        });

        const found = await repository().latestFor({
          workspaceId: foundingWorkspaceId,
          scopeKind: 'epic',
          scopeId: '662',
          repository: 'Example/Widgets',
        });

        expect(found?.repository).toBe('example/widgets');
      },
    );
  }

  private static findsByOwnerNewestFirst(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'finds the newest snapshot among a repository owner’s repositories',
      subject,
      async (repository) => {
        await LatestForCases.keep({
          repository: repository(),
          changes: {
            repository: 'example/widgets',
            emittedAt: '2026-12-05T10:00:00Z',
          },
        });
        await LatestForCases.keep({
          repository: repository(),
          changes: {
            repository: 'example/gadgets',
            emittedAt: '2026-12-05T11:00:00Z',
          },
        });
        await LatestForCases.keep({
          repository: repository(),
          changes: {
            repository: 'examples/other',
            emittedAt: '2026-12-05T12:00:00Z',
          },
        });

        const found = await repository().latestFor({
          workspaceId: foundingWorkspaceId,
          scopeKind: 'epic',
          scopeId: '662',
          owner: 'Example',
        });

        expect(found?.repository).toBe('example/gadgets');
      },
    );
  }

  private static findsAnyRepository(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'finds the newest snapshot of a scope in any repository, including none',
      subject,
      async (repository) => {
        await LatestForCases.keep({
          repository: repository(),
          changes: { repository: null, emittedAt: '2026-12-05T11:00:00Z' },
        });
        await LatestForCases.keep({
          repository: repository(),
          changes: {
            repository: 'example/widgets',
            emittedAt: '2026-12-05T10:00:00Z',
          },
        });

        const found = await repository().latestFor({
          workspaceId: foundingWorkspaceId,
          scopeKind: 'epic',
          scopeId: '662',
        });

        expect(found?.repository).toBe('');
      },
    );
  }

  private static ignoresOtherWorkspacesAndScopes(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'finds nothing for another workspace, kind or id',
      subject,
      async (repository) => {
        await LatestForCases.keep({
          repository: repository(),
          workspaceId: missionIds.otherWorkspace,
          principalId: missionIds.elsewhereBench,
          changes: {},
        });
        await LatestForCases.keep({
          repository: repository(),
          changes: { scopeId: '700' },
        });

        const base = {
          workspaceId: foundingWorkspaceId,
          scopeKind: 'epic',
          scopeId: '662',
        } as const;

        expect(await repository().latestFor(base)).toBeNull();
        expect(
          await repository().latestFor({ ...base, scopeKind: 'initiative' }),
        ).toBeNull();
      },
    );
  }
}
