import type { MappableField } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  FieldMappingRateLimitedError,
  FieldMappingScopeNotFoundError,
} from '#src/objectives/errors.ts';
import { ConnectedTrackerFieldLister } from '#src/objectives/services/tracker-mapping-reader/tracker-field-lister.ts';

const severity: MappableField = {
  id: 'Severity',
  name: 'Severity',
  kind: 'choice',
  options: ['High'],
};

const asked = {
  userId: 'u1',
  workspaceId: 'w1',
  scope: { provider: 'github', key: 'github:acme', login: 'acme' },
  connectionIds: ['first', 'second'],
} as const;

class ListerUnderTest {
  /** Options over a tracker that fails each connection in `failures` and lists for the rest. */
  static failing(failures: Record<string, Error>) {
    return new ConnectedTrackerFieldLister({
      fields: {
        list: async ({ connectionId }) => {
          const failure = failures[connectionId];
          if (failure !== undefined) {
            throw failure;
          }
          return [severity];
        },
      },
    });
  }
}

describe('ConnectedTrackerFieldLister', () => {
  it('asks the next connection when one can’t list the scope', async () => {
    const lister = ListerUnderTest.failing({
      first: new FieldMappingScopeNotFoundError({ scope: 'acme' }),
    });

    expect(await lister.of(asked)).toEqual({
      fields: [severity],
      fieldsError: null,
    });
  });

  it('says why the tracker listed no field', async () => {
    const limited = new FieldMappingRateLimitedError({
      resetAt: new Date('2026-11-26T12:30:00.000Z'),
      cause: null,
    });

    expect(await ListerUnderTest.failing({ first: limited }).of(asked)).toEqual(
      {
        fields: [],
        fieldsError: limited.message,
      },
    );
  });

  it('passes on a failure that isn’t the tracker’s', async () => {
    const lister = ListerUnderTest.failing({
      first: new TypeError('broken'),
    });

    await expect(lister.of(asked)).rejects.toThrow('broken');
  });
});
