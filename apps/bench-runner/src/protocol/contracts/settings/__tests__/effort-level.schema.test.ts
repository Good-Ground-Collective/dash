import { knownTaskEffortLevels } from '@good-ground-collective/agentic-communication-standards';
import { describe, expect, it } from 'vitest';

import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';
import { messageLineSchema } from '#src/protocol/contracts/chat/message-line.schema.ts';
import { effortLevels } from '#src/protocol/contracts/settings/effort-level.schema.ts';

const starts = new StartLines();

describe('effortLevels', () => {
  it('are the levels the standards package knows', () => {
    expect(effortLevels).toEqual(knownTaskEffortLevels);
  });

  it('leaves a start line with an unknown level valid, and with no effort', () => {
    expect(starts.parsed({ effort: 'ultra' }).effort).toBeUndefined();
    expect(starts.parsed({ effort: 'low' }).effort).toBe('low');
  });

  it.each([
    ['an unknown level', 'ultra', undefined],
    ['a known level', 'max', 'max'],
    ['null', null, null],
  ])('reads %s in a message’s settings', (_name, effort, read) => {
    const line = messageLineSchema.parse({
      type: 'message',
      id: 'm-1',
      text: 'Go',
      settings: { model: 'opus', effort },
    });

    expect(line.settings?.model).toBe('opus');
    expect(line.settings?.effort).toBe(read);
  });
});
