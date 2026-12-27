import { describe, expect, it } from 'vitest';

import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';
import type { StartOverrides } from '#src/protocol/__tests__/support/start-lines.ts';
import { startLineSchema } from '#src/protocol/contracts/start-line.schema.ts';

const starts = new StartLines();
const restriction = {
  disablePlugins: ['noise@acme'],
  onlyMcpServers: {
    'plugin:dash-heartbeats:dash': {
      command: '/plugins/dash/mcp.sh',
      args: [],
      env: { CLAUDE_PLUGIN_ROOT: '/plugins/dash' },
      alwaysLoad: true,
    },
  },
};
const agent = {
  id: 'agent-1',
  name: 'Reviewer',
  enablePlugins: [],
  disablePlugins: [],
};

describe('startLineSchema restriction', () => {
  const accepts = (overrides: StartOverrides) =>
    startLineSchema.safeParse(JSON.parse(starts.text(overrides))).success;

  it('takes protocol 2 with a restriction and protocol 1 without', () => {
    expect(starts.parsed({ protocol: 2, restriction }).restriction).toEqual(
      restriction,
    );
    expect(accepts({})).toBe(true);
  });

  it.each([
    ['protocol 2 with no restriction', { protocol: 2 }],
    ['protocol 1 with a restriction', { restriction }],
    ['a restriction for an agent run', { protocol: 2, restriction, agent }],
    [
      'more plugins than a run turns off',
      {
        protocol: 2,
        restriction: {
          ...restriction,
          disablePlugins: Array.from({ length: 51 }, (_, i) => `p${i}@m`),
        },
      },
    ],
  ])('refuses %s', (_name, overrides) => {
    expect(accepts(overrides)).toBe(false);
  });
});
