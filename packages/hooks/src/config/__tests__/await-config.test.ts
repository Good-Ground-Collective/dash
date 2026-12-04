import { describe, expect, it } from 'vitest';

import { AwaitConfig } from '#src/config/await-config.js';

describe('AwaitConfig', () => {
  it('accepts a mailbox root with or without a session', () => {
    expect(
      new AwaitConfig({ mailboxRoot: '/state' }).sessionId,
    ).toBeUndefined();
    expect(
      new AwaitConfig({ mailboxRoot: '/state', sessionId: 'session-a' })
        .sessionId,
    ).toBe('session-a');
  });

  it.each([
    [{ mailboxRoot: '' }],
    [{ mailboxRoot: '/state', sessionId: '' }],
    [{ mailboxRoot: 7 }],
  ])('rejects bad props %j', (props) => {
    // SAFETY: the case is deliberately outside the props type; the schema is what rejects it.
    expect(() => new AwaitConfig(props as never)).toThrow();
  });
});
