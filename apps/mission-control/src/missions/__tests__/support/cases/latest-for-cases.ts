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

/** Finding an owner's newest snapshot of a scope by repository or by repository owner. */
export class LatestForCases {
  static define(subject: MissionStatusRepositorySubject): void {
    LatestForCases.findsByRepository(subject);
    LatestForCases.findsByOwnerNewestFirst(subject);
    LatestForCases.findsAnyRepository(subject);
    LatestForCases.ignoresOtherOwnersAndScopes(subject);
  }

  private static async keep(props: {
    repository: MissionStatusRepository;
    ownerUserId?: string;
    changes: Parameters<typeof MissionStatusFixtures.message>[0];
  }): Promise<void> {
    await props.repository.upsert({
      ownerUserId: props.ownerUserId ?? missionIds.ada,
      principalId: missionIds.deskBench,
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
          ownerUserId: missionIds.ada,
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
          ownerUserId: missionIds.ada,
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
          ownerUserId: missionIds.ada,
          scopeKind: 'epic',
          scopeId: '662',
        });

        expect(found?.repository).toBe('');
      },
    );
  }

  private static ignoresOtherOwnersAndScopes(
    subject: MissionStatusRepositorySubject,
  ): void {
    MissionStatusCaseSuite.case(
      'finds nothing for another owner, kind or id',
      subject,
      async (repository) => {
        await LatestForCases.keep({
          repository: repository(),
          ownerUserId: missionIds.grace,
          changes: {},
        });
        await LatestForCases.keep({
          repository: repository(),
          changes: { scopeId: '700' },
        });

        const base = {
          ownerUserId: missionIds.ada,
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
