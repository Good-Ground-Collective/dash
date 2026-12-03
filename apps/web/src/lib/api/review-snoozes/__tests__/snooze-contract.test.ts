import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { snoozeFields } from '#lib/api/review-snoozes/snooze-contract.ts';

const schema = z.object(snoozeFields);

describe('snoozeFields', () => {
  it('reads when the snooze ends as a date', () => {
    expect(schema.parse({ snoozedUntil: '2026-11-27T09:00:00.000Z' })).toEqual({
      snoozedUntil: new Date('2026-11-27T09:00:00.000Z'),
    });
  });

  it('reads null, and a response from before snoozes existed, as not snoozed', () => {
    expect(schema.parse({ snoozedUntil: null })).toEqual({
      snoozedUntil: null,
    });
    expect(schema.parse({})).toEqual({ snoozedUntil: null });
  });
});
