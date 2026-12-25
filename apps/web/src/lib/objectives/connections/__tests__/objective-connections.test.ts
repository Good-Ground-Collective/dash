import { describe, expect, it } from 'vitest';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { ObjectiveConnections } from '#lib/objectives/connections/objective-connections.ts';

describe('ObjectiveConnections.truncatedRead', () => {
  it.each([
    ['its own capped', 'c-acme', true, true],
    ['its own whole', 'c-acme', false, false],
    ['another capped', 'c-other', true, false],
  ])('reads %s connection', (_, id, truncated, wanted) => {
    expect(
      ObjectiveConnections.truncatedRead({
        connections: [SampleObjectives.connection({ id, truncated })],
        objective: SampleObjectives.epic(),
      }),
    ).toBe(wanted);
  });
});
