import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { StatusMessages } from '#src/messages/mission/__tests__/support/status-messages.js';
import {
  missionHeldSchema,
  missionRunViewSchema,
} from '#src/messages/mission/mission-status-writer.js';
import { missionStatus } from '#src/messages/mission/mission-status.js';
import { missionTrustedLoginLength } from '#src/messages/mission/mission-vocabulary.js';

const held = StatusMessages.fixture('held-run');
const run = held.payload.status.run!;
const at = '2026-12-23T10:15:00Z';

/** The held-run message with its hold replaced. */
class HeldRun {
  static with(value: z.infer<typeof z.json>) {
    return {
      ...held,
      payload: {
        ...held.payload,
        status: { ...held.payload.status, run: { ...run, held: value } },
      },
    };
  }
}

describe('a held mission run', () => {
  it('is read whole, with who held it and when', () => {
    expect(missionStatus.schema.parse(HeldRun.with(run.held))).toEqual(
      StatusMessages.rawFixture('held-run'),
    );
  });

  it.each([
    ['not held', null],
    ['held by nobody known', { at, by: null }],
    [
      'held by the longest login',
      { at, by: 'o'.repeat(missionTrustedLoginLength) },
    ],
  ])('is accepted by the writer and the reader when %s', (_name, value) => {
    expect({
      writer: missionRunViewSchema.safeParse({ ...run, held: value }).success,
      reader: missionStatus.schema.safeParse(HeldRun.with(value)).success,
    }).toEqual({ writer: true, reader: true });
  });

  it.each([
    ['a time that is not ISO', { at: 'yesterday', by: null }],
    ['an empty login', { at, by: '' }],
    [
      'a login past the limit',
      { at, by: 'o'.repeat(missionTrustedLoginLength + 1) },
    ],
    ['no login field', { at }],
  ])('is refused with %s', (_name, value) => {
    expect({
      writer: missionHeldSchema.safeParse(value).success,
      reader: missionStatus.schema.safeParse(HeldRun.with(value)).success,
    }).toEqual({ writer: false, reader: false });
  });

  it('is required of the writer and not of the reader', () => {
    const { held: _held, ...older } = run;
    const message = {
      ...held,
      payload: {
        ...held.payload,
        status: { ...held.payload.status, run: older },
      },
    };

    expect({
      writer: missionRunViewSchema.safeParse(older).success,
      reader: missionStatus.schema.safeParse(message).success,
    }).toEqual({ writer: false, reader: true });
  });
});
