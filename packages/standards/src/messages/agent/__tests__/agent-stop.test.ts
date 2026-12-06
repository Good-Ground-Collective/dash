import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import { agentStop } from '#src/messages/agent/agent-stop.js';

type Payload = z.infer<typeof agentStop.payload>;

await MessageContract.describe(agentStop);

const base: Payload = { sessionId: 'session-1' };

describe('agentStop limits', () => {
  const accepts = (payload: Partial<Payload>) =>
    agentStop.payload.safeParse(payload).success;

  it('needs only a session', () => {
    expect(accepts(base)).toBe(true);
    expect(accepts({ agentId: 'agent-1' })).toBe(false);
  });

  it('limits reason to 1 to 500 characters', () => {
    expect(accepts({ ...base, reason: 'a' })).toBe(true);
    expect(accepts({ ...base, reason: 'a'.repeat(500) })).toBe(true);
    expect(accepts({ ...base, reason: '' })).toBe(false);
    expect(accepts({ ...base, reason: 'a'.repeat(501) })).toBe(false);
  });

  it('limits requestedBy to 1 to 200 characters', () => {
    expect(accepts({ ...base, requestedBy: 'a'.repeat(200) })).toBe(true);
    expect(accepts({ ...base, requestedBy: '' })).toBe(false);
    expect(accepts({ ...base, requestedBy: 'a'.repeat(201) })).toBe(false);
  });

  it('carries nothing that could run a command', () => {
    const fields = Object.keys(agentStop.payload.keyof().enum).sort();

    expect(fields).toEqual(['agentId', 'reason', 'requestedBy', 'sessionId']);
  });
});
