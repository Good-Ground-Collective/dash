import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { StatusMessages } from '#src/messages/mission/__tests__/support/status-messages.js';
import {
  missionItemSchema,
  missionRepositorySchema,
  missionSnapshotSchema,
} from '#src/messages/mission/mission-status-writer.js';
import { missionStatus } from '#src/messages/mission/mission-status.js';
import {
  missionReasonCodes,
  missionRepositoryLimit,
} from '#src/messages/mission/mission-vocabulary.js';

const captures = [
  'flight-rules-repositories',
  'flight-rules-ambiguous-clone',
] as const;

/** The status flight-rules printed, read from the fixture that holds its real output. */
class Printed {
  static status(name: string) {
    return z
      .object({
        payload: z.object({ status: z.record(z.string(), z.unknown()) }),
      })
      .parse(StatusMessages.rawFixture(name)).payload.status;
  }
}

describe('per-repository mission status', () => {
  it.each(captures)(
    'reads the %s capture in the writer and the reader',
    (name) => {
      expect(
        missionSnapshotSchema.safeParse(Printed.status(name)).success,
      ).toBe(true);
      expect(
        missionStatus.schema.safeParse(StatusMessages.rawFixture(name)).success,
      ).toBe(true);
    },
  );

  it.each(captures)('drops every clone path from the %s capture', (name) => {
    const parsed = StatusMessages.fixture(name);

    expect(JSON.stringify(parsed)).not.toContain('clonePath');
    expect(parsed.payload.status.repositories).toHaveLength(1);
    expect(parsed.payload.status.repositories?.[0]).toEqual(
      expect.objectContaining({ repository: 'Good-Ground-Collective/dash' }),
    );
  });

  it('keeps the repository of an item and the signals of its repository', () => {
    const parsed = StatusMessages.fixture('flight-rules-repositories');

    expect(parsed.payload.status.startable[0]?.repository).toBe(
      'Good-Ground-Collective/dash',
    );
    expect(parsed.payload.status.repositories?.[0]).toEqual({
      repository: 'Good-Ground-Collective/dash',
      signals: 'available',
      policyMode: 'when-ready',
      warning: null,
    });
  });

  it('keeps an unread repository with no policy and a warning', () => {
    const parsed = StatusMessages.fixture('flight-rules-ambiguous-clone');

    expect(parsed.payload.status.repositories?.[0]).toEqual(
      expect.objectContaining({
        signals: 'unread',
        policyMode: null,
        warning: expect.stringContaining('no single local clone'),
      }),
    );
  });

  it('names the three repository reason codes', () => {
    expect(missionReasonCodes).toEqual(
      expect.arrayContaining([
        'repository-unset',
        'repository-no-clone',
        'repository-ambiguous-clone',
      ]),
    );
  });
});

describe('an older flight-rules without per-repository status', () => {
  it('reads a status with no item repository and no repositories', () => {
    const older = StatusMessages.fixture('flight-rules-epic-complete');

    expect(older.payload.status).not.toHaveProperty('repositories');
    expect(older.payload.status.inFlight[0]).not.toHaveProperty('repository');
  });

  it('reads a null item repository', () => {
    const base = StatusMessages.fixture('flight-rules-repositories');
    const item = { ...base.payload.status.startable[0]!, repository: null };

    expect(
      StatusMessages.accepts(
        StatusMessages.withPayload({
          status: { ...base.payload.status, startable: [item] },
        }),
      ),
    ).toBe(true);
  });

  it('reads signals and a policy mode it does not know', () => {
    const base = StatusMessages.fixture('flight-rules-repositories');
    const entry = {
      ...base.payload.status.repositories![0]!,
      signals: 'rate-limited',
      policyMode: 'on-green',
    };

    const parsed = missionStatus.schema.parse({
      ...base,
      payload: {
        ...base.payload,
        status: { ...base.payload.status, repositories: [entry] },
      },
    });

    expect(parsed.payload.status.repositories?.[0]).toEqual(entry);
  });
});

describe('the writer for per-repository status', () => {
  const printed = Printed.status('flight-rules-repositories');
  const item = z
    .array(z.record(z.string(), z.unknown()))
    .parse(printed.startable)[0]!;

  it.each(['repository', 'clonePath'])('requires an item %s', (field) => {
    const { [field]: _removed, ...without } = item;

    expect(missionItemSchema.safeParse(item).success).toBe(true);
    expect(missionItemSchema.safeParse(without).success).toBe(false);
  });

  it('refuses a signals or policy mode it does not list', () => {
    const entry = z
      .array(z.record(z.string(), z.unknown()))
      .parse(printed.repositories)[0]!;

    expect(missionRepositorySchema.safeParse(entry).success).toBe(true);
    expect(
      missionRepositorySchema.safeParse({ ...entry, signals: 'other' }).success,
    ).toBe(false);
    expect(
      missionRepositorySchema.safeParse({ ...entry, policyMode: 'other' })
        .success,
    ).toBe(false);
  });

  it('holds exactly the limit of repositories', () => {
    const entry = z
      .array(z.record(z.string(), z.unknown()))
      .parse(printed.repositories)[0]!;
    const listed = (count: number) => ({
      ...printed,
      repositories: Array.from({ length: count }, () => entry),
    });

    expect(
      missionSnapshotSchema.safeParse(listed(missionRepositoryLimit)).success,
    ).toBe(true);
    expect(
      missionSnapshotSchema.safeParse(listed(missionRepositoryLimit + 1))
        .success,
    ).toBe(false);
  });
});
