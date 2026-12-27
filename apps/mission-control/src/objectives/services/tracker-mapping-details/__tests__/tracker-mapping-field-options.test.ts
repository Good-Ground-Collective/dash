import type { MappableField } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  FieldMappingRateLimitedError,
  FieldMappingScopeNotFoundError,
} from '#src/objectives/errors.ts';
import { ConnectedTrackerMappingFieldOptions } from '#src/objectives/services/tracker-mapping-details/tracker-mapping-field-options.ts';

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

class OptionsUnderTest {
  /** Options over a tracker that fails each connection in `failures` and lists for the rest. */
  static failing(failures: Record<string, Error>) {
    return new ConnectedTrackerMappingFieldOptions({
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

describe('ConnectedTrackerMappingFieldOptions', () => {
  it('asks the next connection when one can’t list the scope', async () => {
    const options = OptionsUnderTest.failing({
      first: new FieldMappingScopeNotFoundError({ scope: 'acme' }),
    });

    expect(await options.of(asked)).toEqual({
      fields: [severity],
      fieldsError: null,
    });
  });

  it('says why the tracker listed no field', async () => {
    const limited = new FieldMappingRateLimitedError({
      resetAt: new Date('2026-11-26T12:30:00.000Z'),
      cause: null,
    });

    expect(
      await OptionsUnderTest.failing({ first: limited }).of(asked),
    ).toEqual({
      fields: [],
      fieldsError: limited.message,
    });
  });

  it('passes on a failure that isn’t the tracker’s', async () => {
    const options = OptionsUnderTest.failing({
      first: new TypeError('broken'),
    });

    await expect(options.of(asked)).rejects.toThrow('broken');
  });
});
