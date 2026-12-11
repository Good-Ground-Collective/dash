import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import { StatusMessages } from '#src/messages/mission/__tests__/support/status-messages.js';
import type {
  MissionAction,
  MissionReasonCode,
} from '#src/messages/mission/mission-status-writer.js';
import {
  missionRunViewSchema,
  missionSnapshotSchema,
} from '#src/messages/mission/mission-status-writer.js';
import { missionStatus } from '#src/messages/mission/mission-status.js';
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

/** What flight-rules printed, read from the fixtures that hold its real output. */
class Printed {
  static status(name: string) {
    return z
      .object({
        payload: z.object({ status: z.record(z.string(), z.unknown()) }),
      })
      .parse(StatusMessages.rawFixture(name)).payload.status;
  }
}

const printed = Printed.status;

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
