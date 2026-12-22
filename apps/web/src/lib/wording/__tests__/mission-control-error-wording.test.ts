import { describe, expect, it } from 'vitest';

import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { MissionControlErrorWording } from '#lib/wording/mission-control-error-wording.ts';

const wording = new MissionControlErrorWording({
  messages: new Map([['KNOWN', 'A known sentence.']]),
});

describe('MissionControlErrorWording.explain', () => {
  it('uses the sentence mapped to the code', () => {
    const cause = new MissionControlError({
      path: 'x',
      status: 403,
      code: 'KNOWN',
    });

    expect(wording.explain(cause)).toBe('A known sentence.');
  });

  it('falls back to the error message for an unmapped code', () => {
    const cause = new MissionControlError({
      path: 'x',
      status: 400,
      code: 'OTHER',
    });

    expect(wording.explain(cause)).toBe(cause.message);
  });

  it('is generic for anything that is not a Mission Control error', () => {
    expect(wording.explain(new Error('boom'))).toBe(
      'Something went wrong. Try again.',
    );
  });
});
