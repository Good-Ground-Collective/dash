import { describe, expect, it } from 'vitest';

import { graceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { SeededTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/seeded-tracker-mappings.ts';
import type { MappingRequests } from '#src/objectives/exposures/tracker-mapping-routes/__tests__/support/mapping-requests.ts';

interface Scene {
  seeded: SeededTrackerMappings;
  requests: MappingRequests;
}

/** What the mapping routes answer of a Jira space's name, read and unread. */
export class SpaceNameCases {
  static define(scene: () => Scene): void {
    describe('a Jira mapping whose space has been read by name', () => {
      it('is listed with the name beside its key', async () => {
        await SpaceNameCases.name(scene());

        const response = await scene().requests.send({
          url: '/objectives/mappings',
        });

        expect(response.json().mappings[1]).toMatchObject({
          title: 'NBND',
          name: 'Northbound',
          site: 'acme.atlassian.net',
        });
      });

      it('answers the name on its own page', async () => {
        await SpaceNameCases.name(scene());

        const response = await scene().requests.send({
          url: `/objectives/mappings/${scene().seeded.spaceId}`,
        });

        expect(response.json()).toMatchObject({
          title: 'NBND',
          name: 'Northbound',
        });
      });

      it('is not listed or answered for another workspace', async () => {
        await SpaceNameCases.name(scene());

        const listed = await scene().requests.send(
          { url: '/objectives/mappings' },
          graceId,
        );
        const read = await scene().requests.send(
          { url: `/objectives/mappings/${scene().seeded.spaceId}` },
          graceId,
        );

        expect(listed.json()).toEqual({ mappings: [] });
        expect(read.statusCode).toBe(404);
      });
    });

    describe('a Jira mapping with no name read yet', () => {
      it('answers a null name on its own page', async () => {
        const response = await scene().requests.send({
          url: `/objectives/mappings/${scene().seeded.spaceId}`,
        });

        expect(response.json()).toMatchObject({ title: 'NBND', name: null });
      });
    });
  }

  private static async name({ seeded }: Scene): Promise<void> {
    await seeded.harness.trackerMappings.recordScopeName({
      mappingId: seeded.spaceId,
      name: 'Northbound',
    });
  }
}
