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

describe('startLineSchema boxed', () => {
  const parse = (box: string, overrides: StartOverrides = {}) =>
    startLineSchema.safeParse({
      ...JSON.parse(starts.text(overrides)),
      boxed: JSON.parse(box),
    });
  const paths = (count: number) =>
    Array.from({ length: count }, (_, i) => `/opt/dash/plugins/p${i}`);

  it.each([
    ['a plain run', {}],
    ['an agent run', { agent }],
    ['a restricted run', { protocol: 2, restriction }],
    ['a chat', { kind: 'chat' }],
  ])('takes a box for %s', (_name, overrides) => {
    const boxed = { pluginPaths: paths(16) };

    expect(parse(JSON.stringify(boxed), overrides).data?.boxed).toEqual(boxed);
  });

  it('is absent from the line of a run on the bench machine', () => {
    expect(starts.parsed()).not.toHaveProperty('boxed');
  });

  it.each([
    ['null', null],
    ['no plugin paths', {}],
    ['a relative path', { pluginPaths: ['plugins/dash'] }],
    ['17 paths', { pluginPaths: paths(17) }],
    ['an unknown key', { pluginPaths: [], network: 'host' }],
    ['paths that are not a list', { pluginPaths: '/opt/dash' }],
  ])('refuses a box of %s', (_name, boxed) => {
    expect(parse(JSON.stringify(boxed)).success).toBe(false);
  });
});
