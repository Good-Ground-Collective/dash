import { describe, expect, it } from 'vitest';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import {
  epic,
  item,
  items,
  StatusMessages,
  accepts,
  withItem,
  withPayload,
  withStatus,
} from '#src/messages/mission/__tests__/support/status-messages.js';
import { missionBuckets } from '#src/messages/mission/mission-vocabulary.js';
import { textLimitCases } from '#src/messages/mission/__tests__/support/text-limit-cases.js';
import { missionStatus } from '#src/messages/mission/mission-status.js';
import {
  missionActionLimit,
  missionActions,
  missionBucketLimit,
  missionIdLimit,
  missionScopeKinds,
  missionTicketStatuses,
  missionWaveLimit,
} from '#src/messages/mission/mission-vocabulary.js';

await MessageContract.describe(missionStatus);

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
    expect(missionIdLimit).toBe(200);
    expect(missionActionLimit).toBe(64);
  });
});

describe('missionStatus snapshots', () => {
  it.each([
    'epic-snapshot',
    'initiative-snapshot',
    'long-cycle',
    'unknown-action',
    'qualified-ids',
    'flight-rules-epic-complete',
    'flight-rules-initiative-settled',
    'flight-rules-qualified',
    'planned-wave',
  ])('parses the %s fixture unchanged', (name) => {
    const raw = StatusMessages.rawFixture(name);

    expect(missionStatus.schema.parse(raw)).toEqual(raw);
  });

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

describe('missionStatus planned wave', () => {
  it.each([
    { plannedWave: undefined, success: true },
    { plannedWave: 0, success: true },
    { plannedWave: missionWaveLimit, success: true },
    { plannedWave: -1, success: false },
    { plannedWave: 1.5, success: false },
    { plannedWave: missionWaveLimit + 1, success: false },
  ])(
    'accepts plannedWave $plannedWave: $success',
    ({ plannedWave, success }) => {
      expect(accepts(withItem({ plannedWave }))).toBe(success);
    },
  );
});

describe('missionStatus flight-rules shapes', () => {
  it('keeps an unknown action, the run and excludedBy', () => {
    const raw = StatusMessages.rawFixture('unknown-action');
    const parsed = missionStatus.schema.parse(raw);
    const { status } = parsed.payload;

    expect(status.next).toEqual(['abandon', 'remediate', 'start']);
    expect(status.inFlight.map((entry) => entry.action)).toEqual([
      'abandon',
      'wait',
      'pause',
    ]);
    expect(status.run?.settled[0]).toMatchObject({
      action: 'human',
      holds: true,
    });
    expect(status.awaitingHuman[0]?.excludedBy).toBe('settled');
    expect(status.inFlight[1]!.reasons[0]).toEqual({
      code: 'reviewer-usage-limit',
      detail: 'the reviewer hit its usage limit; resets 2026-12-11T18:00:00Z',
    });
  });

  it('keeps qualified ids in every place an id travels', () => {
    const { status } = missionStatus.schema.parse(
      StatusMessages.rawFixture('qualified-ids'),
    ).payload;
    const longId = status.blocked[1]!.ticket.id;

    expect(longId).toMatch(/^[^/]+\/r{100}#1234567$/);
    expect(status.blocked[0]!.ticket.epicId).toBe('Example/Gadgets#820');
    expect(status.cycles).toEqual([
      ['Example/Gadgets#842', 'Example/Gadgets#843'],
    ]);
    expect(status.crossEpicEdges[1]!.blockerEpic).toBe(longId);
    expect(status.inFlight[0]!.ticket.id).toBe(
      status.inFlight[0]!.ticket.epicId,
    );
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

  it('accepts an action and a next entry this version does not list', () => {
    expect(accepts(withItem({ action: 'abandon' }))).toBe(true);
    expect(accepts(withStatus({ next: ['abandon'] }))).toBe(true);
  });

  it('rejects an empty action and an empty next entry', () => {
    expect(accepts(withItem({ action: '' }))).toBe(false);
    expect(accepts(withStatus({ next: [''] }))).toBe(false);
  });

  it('rejects values outside the closed enums', () => {
    // SAFETY: each value is outside its closed enum on purpose, to check the schema rejects it.
    const outside = (value: string) => value as never;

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
  it.each(missionBuckets)('bounds the %s bucket at 200 items', (bucket) => {
    expect(accepts(withStatus({ [bucket]: items(200) }))).toBe(true);
    expect(accepts(withStatus({ [bucket]: items(201) }))).toBe(false);
  });

  it.each([
    { count: 8, success: true },
    { count: 9, success: false },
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
  it.each(textLimitCases)(
    'accepts $field at $limit characters and rejects one more',
    ({ limit, build }) => {
      expect(accepts(build('x'.repeat(limit)))).toBe(true);
      expect(accepts(build('x'.repeat(limit + 1)))).toBe(false);
    },
  );
});
