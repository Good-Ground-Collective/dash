import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import {
  missionActions,
  missionBucketLimit,
  missionScopeKinds,
  type MissionStatus,
  missionStatus,
  missionTicketStatuses,
} from '#src/messages/mission/mission-status.js';

await MessageContract.describe(missionStatus);

type Payload = MissionStatus['payload'];
type Status = Payload['status'];
type Item = Status['startable'][number];

const buckets = [
  'startable',
  'inFlight',
  'mergeable',
  'awaitingHuman',
  'blocked',
  'done',
] as const;

/** Reads the shared fixtures and builds messages for the tests: a valid base with one part replaced. */
class StatusMessages {
  static rawFixture(name: string): z.infer<typeof z.json> {
    const url = new URL(
      `../../../../fixtures/mission.status.v1/valid/${name}.json`,
      import.meta.url,
    );

    return z.json().parse(JSON.parse(readFileSync(url, 'utf8')));
  }

  static fixture(name: string): MissionStatus {
    return missionStatus.schema.parse(StatusMessages.rawFixture(name));
  }

  static withPayload(changes: Partial<Payload>) {
    return {
      ...epic,
      payload: { ...epic.payload, ...changes },
    };
  }

  static withStatus(changes: Partial<Status>) {
    return StatusMessages.withPayload({
      status: { ...epic.payload.status, ...changes },
    });
  }

  static withItem(changes: Partial<Item>) {
    return StatusMessages.withStatus({
      startable: [{ ...item, ...changes }],
    });
  }

  static accepts(candidate: ReturnType<typeof StatusMessages.withPayload>) {
    return missionStatus.schema.safeParse(candidate).success;
  }

  static items(count: number) {
    return Array.from({ length: count }, () => item);
  }
}

const epic = StatusMessages.fixture('epic-snapshot');
const item: Item = epic.payload.status.startable[0]!;

const { withPayload, withStatus, withItem, accepts, items } = StatusMessages;

describe('missionStatus', () => {
  it('lists its enums', () => {
    expect(missionActions).toEqual([
      'start',
      'merge',
      'remediate',
      'close',
      'wait',
      'human',
      'none',
    ]);
    expect(missionTicketStatuses).toEqual([
      'todo',
      'in-progress',
      'in-review',
      'done',
    ]);
    expect(missionScopeKinds).toEqual(['epic', 'initiative']);
    expect(missionBucketLimit).toBe(200);
  });
});

describe('missionStatus snapshots', () => {
  it.each(['epic-snapshot', 'initiative-snapshot', 'long-cycle'])(
    'parses the %s fixture unchanged',
    (name) => {
      const raw = StatusMessages.rawFixture(name);

      expect(missionStatus.schema.parse(raw)).toEqual(raw);
    },
  );

  it('rejects a status whose v is not 1', () => {
    const status = { ...epic.payload.status, v: 2 };

    // SAFETY: v 2 is outside the literal type on purpose, to check the schema rejects it.
    expect(accepts(withPayload({ status: status as never }))).toBe(false);
  });

  it('strips an unknown field inside status, item and pr', () => {
    const mergeable = epic.payload.status.mergeable[0]!;
    const withExtras = {
      ...epic,
      payload: {
        ...epic.payload,
        status: {
          ...epic.payload.status,
          futureField: true,
          mergeable: [
            { ...mergeable, extra: 1, pr: { ...mergeable.pr, extra: 1 } },
          ],
        },
      },
    };

    const parsed = missionStatus.schema.parse(withExtras);

    expect(parsed.payload.status).not.toHaveProperty('futureField');
    expect(parsed.payload.status.mergeable[0]).not.toHaveProperty('extra');
    expect(parsed.payload.status.mergeable[0]!.pr).not.toHaveProperty('extra');
  });

  it('accepts a payload without a repository', () => {
    expect(accepts(withPayload({ repository: undefined }))).toBe(true);
  });

  it.each([
    { repository: 'widgets', success: false },
    { repository: 'a/b/c', success: false },
    { repository: 'example/widgets', success: true },
  ])('accepts repository $repository: $success', ({ repository, success }) => {
    expect(accepts(withPayload({ repository }))).toBe(success);
  });

  it('requires a lowercase harness name', () => {
    expect(accepts(withPayload({ harness: 'Claude Code' }))).toBe(false);
  });
});

describe('missionStatus enums', () => {
  it.each(missionActions)('accepts the action %s', (action) => {
    expect(accepts(withItem({ action }))).toBe(true);
  });

  it.each(missionTicketStatuses)('accepts the ticket status %s', (status) => {
    expect(accepts(withItem({ ticket: { ...item.ticket, status } }))).toBe(
      true,
    );
  });

  it.each(missionScopeKinds)('accepts the scope kind %s', (kind) => {
    expect(accepts(withPayload({ scope: { kind, id: '1' } }))).toBe(true);
  });

  it('rejects values outside the closed enums', () => {
    // SAFETY: each value is outside its closed enum on purpose, to check the schema rejects it.
    const outside = (value: string) => value as never;

    expect(accepts(withItem({ action: outside('abandon') }))).toBe(false);
    expect(
      accepts(
        withItem({ ticket: { ...item.ticket, status: outside('blocked') } }),
      ),
    ).toBe(false);
    expect(
      accepts(withPayload({ scope: { kind: outside('story'), id: '1' } })),
    ).toBe(false);
  });

  it('accepts any bounded reason code', () => {
    expect(
      accepts(withItem({ reasons: [{ code: 'brand-new-code', detail: '' }] })),
    ).toBe(true);
  });
});

describe('missionStatus counts', () => {
  it.each(buckets)('bounds the %s bucket at 200 items', (bucket) => {
    expect(accepts(withStatus({ [bucket]: items(200) }))).toBe(true);
    expect(accepts(withStatus({ [bucket]: items(201) }))).toBe(false);
  });

  it.each([
    { count: 20, success: true },
    { count: 21, success: false },
  ])('accepts $count reasons: $success', ({ count, success }) => {
    const reasons = Array.from({ length: count }, () => ({
      code: 'x',
      detail: 'y',
    }));

    expect(accepts(withItem({ reasons }))).toBe(success);
  });

  it.each([
    { count: 50, success: true },
    { count: 51, success: false },
  ])('accepts $count warnings: $success', ({ count, success }) => {
    const warnings = Array.from({ length: count }, () => 'w');

    expect(accepts(withStatus({ warnings }))).toBe(success);
  });

  it('accepts a null blockerEpic and justification', () => {
    const edge = {
      ticket: '1',
      ticketEpic: '2',
      blockedBy: '3',
      blockerEpic: null,
      justification: null,
    };

    expect(accepts(withStatus({ crossEpicEdges: [edge] }))).toBe(true);
  });
});

describe('missionStatus text limits', () => {
  it.each([
    {
      field: 'scope.id',
      limit: 64,
      build: (text: string) =>
        withPayload({ scope: { kind: 'epic', id: text } }),
    },
    {
      field: 'ticket.title',
      limit: 500,
      build: (text: string) =>
        withItem({ ticket: { ...item.ticket, title: text } }),
    },
    {
      field: 'reasons[].code',
      limit: 64,
      build: (text: string) =>
        withItem({ reasons: [{ code: text, detail: '' }] }),
    },
    {
      field: 'reasons[].detail',
      limit: 1000,
      build: (text: string) =>
        withItem({ reasons: [{ code: 'x', detail: text }] }),
    },
    {
      field: 'warnings[]',
      limit: 500,
      build: (text: string) => withStatus({ warnings: [text] }),
    },
    {
      field: 'sessionId',
      limit: 256,
      build: (text: string) => withPayload({ sessionId: text }),
    },
  ])(
    'accepts $field at $limit characters and rejects one more',
    ({ limit, build }) => {
      expect(accepts(build('x'.repeat(limit)))).toBe(true);
      expect(accepts(build('x'.repeat(limit + 1)))).toBe(false);
    },
  );
});
