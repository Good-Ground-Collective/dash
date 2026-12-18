import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  MissionScopeKey,
  missionScopeKeySchema,
} from '#src/messages/mission/mission-scope-key.js';
import { missionScopeKindSchema } from '#src/messages/mission/mission-status-writer.js';

const cases = z
  .array(
    z.object({
      description: z.string(),
      kind: missionScopeKindSchema,
      id: z.string(),
      repository: z.string(),
      key: missionScopeKeySchema.nullable(),
      fileName: z.string().nullable(),
    }),
  )
  .parse(
    JSON.parse(
      readFileSync(
        new URL(
          '../../../../fixtures/mission-scope-keys/cases.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );

describe('MissionScopeKey', () => {
  it('matches the shared cases', () => {
    expect(cases.length).toBeGreaterThan(0);

    for (const { description, kind, id, repository, key, fileName } of cases) {
      const got = MissionScopeKey.of({ kind, id, repository });

      expect(got, description).toEqual(key);
      expect(got && `${MissionScopeKey.name(got)}.json`, description).toBe(
        fileName,
      );
    }
  });

  it('names a key by its kind and a hash of its parts', () => {
    const name = MissionScopeKey.name({
      repository: 'acme/api',
      kind: 'epic',
      id: '12',
    });

    expect(name).toMatch(/^epic-[0-9a-f]{64}$/);
  });

  it('names two keys that differ in one part differently', () => {
    const epic = { repository: 'acme/api', kind: 'epic', id: '12' } as const;

    expect(MissionScopeKey.name({ ...epic, id: '13' })).not.toBe(
      MissionScopeKey.name(epic),
    );
    expect(MissionScopeKey.name({ ...epic, repository: '' })).not.toBe(
      MissionScopeKey.name(epic),
    );
  });
});
