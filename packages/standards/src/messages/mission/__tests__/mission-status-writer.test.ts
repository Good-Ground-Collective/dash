import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import { StatusMessages } from '#src/messages/mission/__tests__/support/status-messages.js';
import type {
  MissionAction,
  MissionReasonCode,
} from '#src/messages/mission/mission-status-writer.js';
import {
  missionGoAheadSchema,
  missionItemSchema,
  missionRunViewSchema,
  missionSnapshotSchema,
  missionTicketSchema,
} from '#src/messages/mission/mission-status-writer.js';
import { missionStatus } from '#src/messages/mission/mission-status.js';
import {
  missionBaseLimit,
  missionRepositoryLength,
  missionWaveLimit,
} from '#src/messages/mission/mission-vocabulary.js';
import type {
  missionActions,
  missionReasonCodes,
} from '#src/messages/mission/mission-vocabulary.js';

const flightRulesOutputs = [
  'flight-rules-epic-complete',
  'flight-rules-initiative-settled',
  'flight-rules-qualified',
  'unknown-action',
] as const;

const buckets = [
  'startable',
  'inFlight',
  'mergeable',
  'awaitingHuman',
  'blocked',
  'done',
] as const;

/** What flight-rules printed, read from the fixtures that hold its real output. */
class Printed {
  /** An older fixture as a current flight-rules would print it: null repository fields on every item, no repositories, and a run that is not held. */
  static withRepositories(name: string) {
    const status = StatusMessages.rawStatus(name);
    const itemsOf = (bucket: string) =>
      z
        .array(z.object({ ticket: z.record(z.string(), z.unknown()) }).loose())
        .parse(status[bucket]);

    return {
      ...status,
      repositories: [],
      run: z
        .record(z.string(), z.unknown())
        .nullable()
        .transform((run) => run && { ...run, held: null })
        .parse(status.run ?? null),
      ...Object.fromEntries(
        buckets.map((bucket) => [
          bucket,
          itemsOf(bucket).map((item) => ({
            ...item,
            repository: null,
            clonePath: null,
            ticket: { ...item.ticket, repository: null },
          })),
        ]),
      ),
    };
  }
}

const printed = Printed.withRepositories;

const repositoryBases = StatusMessages.rawFixture(
  'flight-rules-repository-bases',
);
const repositoryBasesStatus = printed('flight-rules-repository-bases');

describe('missionSnapshotSchema', () => {
  it.each(flightRulesOutputs.slice(0, 3))(
    'accepts what flight-rules printed in %s',
    (name) => {
      expect(missionSnapshotSchema.safeParse(printed(name)).success).toBe(true);
    },
  );

  it('rejects an action or reason code flight-rules does not report', () => {
    const status = missionSnapshotSchema.parse(
      printed('flight-rules-epic-complete'),
    );
    const item = status.inFlight[0]!;

    expect(
      missionSnapshotSchema.safeParse({
        ...status,
        inFlight: [{ ...item, action: 'abandon' }],
      }).success,
    ).toBe(false);
    expect(
      missionSnapshotSchema.safeParse({
        ...status,
        inFlight: [
          { ...item, reasons: [{ code: 'brand-new-code', detail: '' }] },
        ],
      }).success,
    ).toBe(false);
  });

  it('requires the run and excludedBy a reader may do without', () => {
    const { run: _run, ...withoutRun } = missionSnapshotSchema.parse(
      printed('flight-rules-epic-complete'),
    );

    expect(missionSnapshotSchema.safeParse(withoutRun).success).toBe(false);
  });

  it('reads a settled item as a holding one or not, and takes a run of null', () => {
    const run = missionSnapshotSchema.parse(
      printed('flight-rules-initiative-settled'),
    ).run;

    expect(missionRunViewSchema.safeParse(run).success).toBe(true);
    expect(run?.settled[0]?.holds).toBe(true);
  });

  it('infers the known actions and codes as literal unions', () => {
    expectTypeOf<MissionAction>().toEqualTypeOf<
      (typeof missionActions)[number]
    >();
    expectTypeOf<MissionReasonCode>().toEqualTypeOf<
      (typeof missionReasonCodes)[number]
    >();
  });
});

describe('missionStatus reading what the writer schema writes', () => {
  it.each(flightRulesOutputs)('reads %s whole', (name) => {
    const raw = StatusMessages.rawFixture(name);

    expect(missionStatus.schema.parse(raw)).toEqual(raw);
  });
});

describe('planned wave', () => {
  const startableItem = () =>
    missionSnapshotSchema.parse(repositoryBasesStatus).startable[0]!;

  it.each([
    { plannedWave: undefined, success: true },
    { plannedWave: 0, success: true },
    { plannedWave: missionWaveLimit, success: true },
    { plannedWave: null, success: false },
    { plannedWave: -1, success: false },
    { plannedWave: missionWaveLimit + 1, success: false },
  ])(
    'takes plannedWave $plannedWave in the writer: $success',
    ({ plannedWave, success }) => {
      expect(
        missionItemSchema.safeParse({ ...startableItem(), plannedWave })
          .success,
      ).toBe(success);
    },
  );
});

describe('ticket repository', () => {
  const slug = 'good-ground-collective/dash';

  const startableTicket = () =>
    missionSnapshotSchema.parse(repositoryBasesStatus).startable[0]!.ticket;

  it('reads current flight-rules output in the writer and the reader, keeping a null repository and two bases', () => {
    const snapshot = missionSnapshotSchema.parse(repositoryBasesStatus);
    const message = missionStatus.schema.parse(repositoryBases);

    expect(snapshot.startable[0]?.ticket.repository).toBeNull();
    expect(Object.keys(snapshot.run?.goAhead.bases ?? {})).toHaveLength(2);
    expect(message.payload.status.startable[0]?.ticket.repository).toBeNull();
    expect(message.payload.status.run?.goAhead.bases).toEqual(
      snapshot.run?.goAhead.bases,
    );
    expect(message).toEqual(repositoryBases);
  });

  it('keeps a repository an item names, in the writer and the reader', () => {
    const snapshot = missionSnapshotSchema.parse(repositoryBasesStatus);
    const [first, ...rest] = snapshot.startable;
    const named = {
      ...snapshot,
      startable: [
        { ...first!, ticket: { ...first!.ticket, repository: slug } },
        ...rest,
      ],
    };
    const message = missionStatus.schema.parse(repositoryBases);

    expect(
      missionSnapshotSchema.parse(named).startable[0]?.ticket.repository,
    ).toBe(slug);
    expect(
      missionStatus.schema.parse({
        ...message,
        payload: { ...message.payload, status: named },
      }).payload.status.startable[0]?.ticket.repository,
    ).toBe(slug);
  });

  it('requires the repository in the writer and takes null or an owner/repo slug', () => {
    const { repository: _repository, ...without } = startableTicket();

    expect(missionTicketSchema.safeParse(without).success).toBe(false);
    expect(
      missionTicketSchema.safeParse({ ...without, repository: slug }).success,
    ).toBe(true);
  });

  it.each([
    'widget',
    'acme/',
    '/widget',
    'acme/widget/extra',
    'a b/c',
    `o/${'r'.repeat(missionRepositoryLength - 1)}`,
  ])('refuses the repository %s in the writer', (repository) => {
    expect(
      missionTicketSchema.safeParse({ ...startableTicket(), repository })
        .success,
    ).toBe(false);
  });
});

describe('go-ahead bases', () => {
  it('defaults the bases to none in the writer, for a run stored before bases existed', () => {
    const { bases: _bases, ...stored } = missionGoAheadSchema.parse(
      missionSnapshotSchema.parse(repositoryBasesStatus).run?.goAhead,
    );

    expect(missionGoAheadSchema.parse(stored).bases).toEqual({});
  });

  it.each([
    ['an entry past the limit', missionBaseLimit + 1, 'o/r', 'main'],
    ['an empty key', 1, '', 'main'],
    ['a key over 256 characters', 1, `o/${'r'.repeat(255)}`, 'main'],
    ['an empty branch', 1, 'o/r', ''],
    ['a branch over 256 characters', 1, 'o/r', 'b'.repeat(257)],
  ])('refuses bases with %s in the writer', (_name, count, key, branch) => {
    const bases = Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        count > 1 ? `${key}${index}` : key,
        branch,
      ]),
    );
    const goAhead = missionSnapshotSchema.parse(repositoryBasesStatus).run!
      .goAhead;

    expect(missionGoAheadSchema.safeParse({ ...goAhead, bases }).success).toBe(
      false,
    );
  });

  it('holds exactly the limit of bases', () => {
    const bases = Object.fromEntries(
      Array.from({ length: missionBaseLimit }, (_, index) => [
        `o/r${index}`,
        'main',
      ]),
    );
    const goAhead = missionSnapshotSchema.parse(repositoryBasesStatus).run!
      .goAhead;

    expect(missionGoAheadSchema.safeParse({ ...goAhead, bases }).success).toBe(
      true,
    );
  });
});

describe('an older flight-rules', () => {
  it('reads an item and a go-ahead of an older flight-rules without either field', () => {
    const older = StatusMessages.fixture('flight-rules-initiative-settled');
    const { goAhead } = older.payload.status.run!;

    expect(missionStatus.schema.parse(older)).toEqual(older);
    expect(goAhead).not.toHaveProperty('bases');
    expect(
      older.payload.status.startable[0]?.ticket ??
        older.payload.status.done[0]?.ticket,
    ).not.toHaveProperty('repository');
  });
});
