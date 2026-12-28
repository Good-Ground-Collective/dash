import { describe, expect, it } from 'vitest';

import { TrackerValueAlreadyMappedError } from '#src/objectives/definitions/tracker-mappings/tracker-mapping-errors.ts';
import type { TrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const severity = { id: 'customfield_1', name: 'Severity' };
const jiraSpace = {
  provider: 'jira',
  scopeKey: 'jira:acme.atlassian.net/DL',
} as const;
const githubOrganization = {
  provider: 'github',
  scopeKey: 'github:acme',
} as const;

/** What every `TrackerMappingRepository` does with priority and due date. */
export class TrackerFieldCases {
  static define(repository: () => TrackerMappingRepository): void {
    TrackerFieldCases.fields(repository);
    TrackerFieldCases.reset(repository);
    TrackerFieldCases.rows(repository);
    TrackerFieldCases.seen(repository);
    TrackerFieldCases.removal(repository);
  }

  private static async mappingOf(
    mappings: TrackerMappingRepository,
    scope: typeof jiraSpace | typeof githubOrganization,
  ) {
    const { id } = await mappings.findOrCreate({
      workspaceId: foundingWorkspaceId,
      ...scope,
    });
    const read = async () => {
      const [mapping] = await mappings.fieldMappings({
        workspaceId: foundingWorkspaceId,
      });
      return mapping;
    };
    const see = async (...values: string[]) =>
      mappings.recordSeen({
        workspaceId: foundingWorkspaceId,
        mappingId: id,
        values: values.map((value) => ({
          kind: 'priority',
          value,
          ticketCount: 1,
        })),
      });
    return { id, read, see };
  }

  private static fields(repository: () => TrackerMappingRepository): void {
    describe('choosing the priority and due date fields', () => {
      it('holds each chosen field with its name, and none once cleared', async () => {
        const mappings = repository();
        const { id, read } = await TrackerFieldCases.mappingOf(
          mappings,
          jiraSpace,
        );

        await mappings.setPriorityField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: severity,
        });
        await mappings.setDueDateField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: severity,
        });
        expect(await read()).toMatchObject({
          priorityField: severity,
          dueDateField: severity,
        });

        await mappings.setDueDateField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: null,
        });
        expect((await read())?.dueDateField).toBeNull();
      });

      it('keeps the rows when the field read stays the same, and empties them when it changes', async () => {
        const mappings = repository();
        const { id, read, see } = await TrackerFieldCases.mappingOf(
          mappings,
          jiraSpace,
        );
        await see('High');

        await mappings.setPriorityField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: { id: 'priority', name: 'Priority' },
        });
        expect((await read())?.priorities).toEqual([
          { value: 'High', priority: 'P1' },
        ]);

        await mappings.setPriorityField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: severity,
        });
        expect(await read()).toMatchObject({
          priorities: [],
          seenPriorities: [],
        });
      });
    });
  }

  private static reset(repository: () => TrackerMappingRepository): void {
    describe('resetting the priority field', () => {
      it('no longer applies a chosen field’s rows once the choice is reset', async () => {
        const mappings = repository();
        const { id, read, see } = await TrackerFieldCases.mappingOf(
          mappings,
          jiraSpace,
        );
        await mappings.setPriorityField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: severity,
        });
        await mappings.setPriority({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          priority: 'P3',
          values: ['High', 'Sev 1'],
        });
        await see('High', 'Sev 1');

        await mappings.setPriorityField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: null,
        });

        expect(await read()).toMatchObject({
          priorityField: null,
          priorities: [],
          seenPriorities: [],
        });

        await see('High', 'Sev 1');
        expect((await read())?.priorities).toEqual([
          { value: 'High', priority: 'P1' },
        ]);
      });
    });
  }

  private static rows(repository: () => TrackerMappingRepository): void {
    describe('setting a priority row', () => {
      it('replaces the row’s values and refuses one another row holds', async () => {
        const mappings = repository();
        const { id, read } = await TrackerFieldCases.mappingOf(
          mappings,
          jiraSpace,
        );
        const row = { mappingId: id };
        await mappings.setPriority({
          workspaceId: foundingWorkspaceId,
          ...row,
          priority: 'P1',
          values: ['Sev 0'],
        });
        await mappings.setPriority({
          workspaceId: foundingWorkspaceId,
          ...row,
          priority: 'P1',
          values: ['Sev 1', 'Sev 1'],
        });
        await mappings.setPriority({
          workspaceId: foundingWorkspaceId,
          ...row,
          priority: 'P2',
          values: ['Sev 2'],
        });

        await expect(
          mappings.setPriority({
            workspaceId: foundingWorkspaceId,
            ...row,
            priority: 'P2',
            values: ['Sev 3', 'Sev 1'],
          }),
        ).rejects.toThrow(TrackerValueAlreadyMappedError);

        expect((await read())?.priorities).toEqual([
          { value: 'Sev 1', priority: 'P1' },
          { value: 'Sev 2', priority: 'P2' },
        ]);
      });
    });
  }

  private static seen(repository: () => TrackerMappingRepository): void {
    describe('meeting priority values', () => {
      it('places a value in its default row only the first time it is met', async () => {
        const mappings = repository();
        const { id, read, see } = await TrackerFieldCases.mappingOf(
          mappings,
          jiraSpace,
        );

        await see('High', 'Someday', 'P2 soon');
        await mappings.setPriority({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          priority: 'P1',
          values: [],
        });
        await see('High', 'Someday');

        expect(await read()).toMatchObject({
          priorities: [{ value: 'P2 soon', priority: 'P2' }],
          seenPriorities: ['High', 'P2 soon', 'Someday'],
        });
      });
    });
  }

  private static removal(repository: () => TrackerMappingRepository): void {
    describe('clearing the priority field of a mapping with P rows', () => {
      it('leaves a GitHub organization no rows and no seen values', async () => {
        const mappings = repository();
        const { id, read, see } = await TrackerFieldCases.mappingOf(
          mappings,
          githubOrganization,
        );
        await mappings.setPriorityField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: severity,
        });
        await mappings.setPriority({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          priority: 'P1',
          values: ['Sev 0'],
        });
        await see('High');

        await mappings.setPriorityField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: null,
        });

        expect(await read()).toMatchObject({
          priorityField: null,
          priorities: [],
          seenPriorities: [],
        });
      });

      it('keeps the rows of a Jira space that chose the system Priority', async () => {
        const mappings = repository();
        const { id, read, see } = await TrackerFieldCases.mappingOf(
          mappings,
          jiraSpace,
        );
        await mappings.setPriorityField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: { id: 'priority', name: 'Priority' },
        });
        await see('High');

        await mappings.setPriorityField({
          workspaceId: foundingWorkspaceId,
          mappingId: id,
          field: null,
        });

        expect(await read()).toMatchObject({
          priorityField: null,
          priorities: [{ value: 'High', priority: 'P1' }],
          seenPriorities: ['High'],
        });
      });
    });
  }
}
