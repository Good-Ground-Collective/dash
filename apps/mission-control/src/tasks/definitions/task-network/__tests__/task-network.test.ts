import { describe, expect, it } from 'vitest';

import { storedTaskNetworkSchema } from '#src/tasks/definitions/task-network/task-network.ts';

describe('storedTaskNetworkSchema', () => {
  it.each([
    { stored: null, network: 'internet' },
    { stored: 'internet', network: 'internet' },
    { stored: 'local', network: 'local' },
    { stored: 'Local', network: 'internet' },
    { stored: 'lan', network: 'internet' },
  ])('reads a stored $stored as $network', ({ stored, network }) => {
    expect(storedTaskNetworkSchema.parse(stored)).toBe(network);
  });
});
