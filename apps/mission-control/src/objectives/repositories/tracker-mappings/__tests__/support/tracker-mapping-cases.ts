import { describe, expect, it } from 'vitest';

import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  TrackerStageSourceConflictError,
  TrackerValueAlreadyMappedError,
} from '#src/objectives/definitions/tracker-mappings/tracker-mapping-errors.ts';
import type { TrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const acme = {
  workspaceId: foundingWorkspaceId,
  provider: 'github',
  scopeKey: 'github:acme',
} as const;

/** What every `TrackerMappingRepository` does, whatever holds its rows. */
export class TrackerMappingCases {
  static define(repository: () => TrackerMappingRepository): void {
    TrackerMappingCases.mappings(repository);
    TrackerMappingCases.scopeNames(repository);
    TrackerMappingCases.stageRows(repository);
    TrackerMappingCases.refusals(repository);
    TrackerMappingCases.seenValues(repository);
  }

  private static scopeNames(repository: () => TrackerMappingRepository): void {
    describe('a scope’s name', () => {
      it('is null until recorded, and then the latest one', async () => {
        const mappings = repository();
        const { id: mappingId } = await mappings.findOrCreate(acme);
        const name = async () =>
          (await mappings.list(acme)).map(({ scopeName }) => scopeName);
        expect(await name()).toEqual([null]);

        await mappings.recordScopeName({ mappingId, name: 'Acme' });
        await mappings.recordScopeName({ mappingId, name: 'Acme Inc' });

        expect(await name()).toEqual(['Acme Inc']);
        const [held] = await mappings.fieldMappings(acme);
        expect(held?.scopeName).toBe('Acme Inc');
      });
    });
  }

  private static mappings(repository: () => TrackerMappingRepository): void {
    describe('finding a mapping', () => {
      it('creates one for each workspace and scope, and then finds it again', async () => {
        const mappings = repository();

        const created = await mappings.findOrCreate(acme);
        const found = await mappings.findOrCreate(acme);
        const theirs = await mappings.findOrCreate({
          ...acme,
          workspaceId: otherWorkspaceId,
        });

        expect(created).toEqual({ id: expect.any(String), ...acme });
        expect(found.id).toBe(created.id);
        expect(theirs.id).not.toBe(created.id);
      });

      it('lists only the workspace’s mappings, by scope key', async () => {
        const mappings = repository();
        await mappings.findOrCreate({
          ...acme,
          provider: 'jira',
          scopeKey: 'jira:acme.atlassian.net/DL',
        });
        await mappings.findOrCreate(acme);
        await mappings.findOrCreate({
          ...acme,
          workspaceId: otherWorkspaceId,
          scopeKey: 'github:beta',
        });

        const listed = await mappings.list({
          workspaceId: foundingWorkspaceId,
        });

        expect(
          listed.map(({ scopeKey, unmappedCount }) => [
            scopeKey,
            unmappedCount,
          ]),
        ).toEqual([
          ['github:acme', 0],
          ['jira:acme.atlassian.net/DL', 0],
        ]);
      });
    });
  }

  private static stageRows(repository: () => TrackerMappingRepository): void {
    describe('setting a stage row', () => {
      it('replaces the row’s values and lists rows with the furthest stage last', async () => {
        const mappings = repository();
        const { id: mappingId } = await mappings.findOrCreate(acme);
        const done = { mappingId, stage: 'done', source: 'label' } as const;
        await mappings.setStage({ ...done, values: ['shipped', 'closed'] });
        await mappings.setStage({
          mappingId,
          stage: 'verification',
          source: 'project_status',
          values: ['In QA', 'In QA'],
        });

        await mappings.setStage({ ...done, values: ['released', 'closed'] });

        expect(await mappings.stageValues({ mappingId })).toEqual([
          {
            stage: 'verification',
            source: 'project_status',
            values: ['In QA'],
          },
          { stage: 'done', source: 'label', values: ['closed', 'released'] },
        ]);
      });

      it('takes a second source once the row is emptied', async () => {
        const mappings = repository();
        const { id: mappingId } = await mappings.findOrCreate(acme);
        const row = { mappingId, stage: 'doing' } as const;
        await mappings.setStage({ ...row, source: 'label', values: ['wip'] });

        await mappings.setStage({
          ...row,
          source: 'project_status',
          values: [],
        });
        await mappings.setStage({
          ...row,
          source: 'project_status',
          values: ['In Progress'],
        });

        expect(await mappings.stageValues({ mappingId })).toEqual([
          {
            stage: 'doing',
            source: 'project_status',
            values: ['In Progress'],
          },
        ]);
      });
    });
  }

  private static refusals(repository: () => TrackerMappingRepository): void {
    describe('refusing a stage row', () => {
      it('refuses a second source for a row that holds values, keeping them', async () => {
        const mappings = repository();
        const { id: mappingId } = await mappings.findOrCreate(acme);
        const row = { mappingId, stage: 'doing' } as const;
        await mappings.setStage({ ...row, source: 'label', values: ['wip'] });

        await expect(
          mappings.setStage({
            ...row,
            source: 'project_status',
            values: ['In Progress'],
          }),
        ).rejects.toThrow(TrackerStageSourceConflictError);
        expect(await mappings.stageValues({ mappingId })).toEqual([
          { stage: 'doing', source: 'label', values: ['wip'] },
        ]);
      });

      it('refuses a value another row holds, keeping both rows', async () => {
        const mappings = repository();
        const { id: mappingId } = await mappings.findOrCreate(acme);
        const source = 'label';
        await mappings.setStage({
          mappingId,
          stage: 'doing',
          source,
          values: ['wip'],
        });
        await mappings.setStage({
          mappingId,
          stage: 'review',
          source,
          values: ['pr'],
        });

        await expect(
          mappings.setStage({
            mappingId,
            stage: 'review',
            source,
            values: ['pr', 'wip'],
          }),
        ).rejects.toThrow(TrackerValueAlreadyMappedError);
        expect(await mappings.stageValues({ mappingId })).toEqual([
          { stage: 'doing', source, values: ['wip'] },
          { stage: 'review', source, values: ['pr'] },
        ]);
      });
    });
  }

  private static seenValues(repository: () => TrackerMappingRepository): void {
    describe('counting unmapped values', () => {
      it('counts the seen values no row holds under their own source, leaving priorities out', async () => {
        const mappings = repository();
        const { id: mappingId } = await mappings.findOrCreate(acme);
        await mappings.recordSeen({
          mappingId,
          values: [
            { kind: 'label', value: 'wip', ticketCount: 2 },
            { kind: 'label', value: 'Done', ticketCount: 1 },
            { kind: 'project_status', value: 'Done', ticketCount: 4 },
            { kind: 'priority', value: 'High', ticketCount: 3 },
          ],
        });
        await mappings.setStage({
          mappingId,
          stage: 'done',
          source: 'project_status',
          values: ['Done'],
        });

        await mappings.recordSeen({
          mappingId,
          values: [{ kind: 'label', value: 'wip', ticketCount: 5 }],
        });

        const [listed] = await mappings.list({
          workspaceId: foundingWorkspaceId,
        });
        expect(listed?.unmappedCount).toBe(2);
      });
    });
  }
}
