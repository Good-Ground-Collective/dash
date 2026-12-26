import { describe, expect, it } from 'vitest';

import type { LiveEventAudience } from '#src/live/contracts/live-event.ts';
import { CapturedWorkspaceAudience } from '#src/live/services/workspace-audience/workspace-audience.ts';

const userId = '00000000-0000-4000-8000-00000000000a';
const someoneElse = '00000000-0000-4000-8000-00000000000b';
const here = '00000000-0000-4000-8000-0000000000a1';
const there = '00000000-0000-4000-8000-0000000000a2';

class Streams {
  static receives(
    workspaceId: string | null,
    audience: LiveEventAudience,
  ): boolean {
    return new CapturedWorkspaceAudience({ userId, workspaceId }).includes({
      type: 'briefing.ready',
      audience,
      data: {},
    });
  }
}

describe('CapturedWorkspaceAudience', () => {
  it.each([
    ['its workspace', here, true],
    ['another workspace', there, false],
    ['no workspace', undefined, true],
  ])(
    'decides on a person event that names %s',
    (_label, workspaceId, received) => {
      expect(
        Streams.receives(here, { kind: 'person', userId, workspaceId }),
      ).toBe(received);
    },
  );

  it('gives a stream in no workspace only the person events that name none', () => {
    expect(Streams.receives(null, { kind: 'person', userId })).toBe(true);
    expect(
      Streams.receives(null, { kind: 'person', userId, workspaceId: here }),
    ).toBe(false);
  });

  it('never gives another person’s event, whatever workspace it names', () => {
    expect(
      Streams.receives(here, {
        kind: 'person',
        userId: someoneElse,
        workspaceId: here,
      }),
    ).toBe(false);
  });
});
