import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { benchUpdateActions } from '#src/benches/definitions/bench-update-actions/bench-update-actions.ts';

const daemonActions = new URL(
  '../../../../../../bench-daemon/internal/harnessupdate/actions.go',
  import.meta.url,
);

describe('benchUpdateActions', () => {
  it('names the same ids as the bench daemon action table', () => {
    const source = readFileSync(daemonActions, 'utf8');
    const goIds = [...source.matchAll(/Action = "([^"]+)"/g)].map(
      (match) => match[1],
    );

    expect(goIds).toHaveLength(2);
    expect([...benchUpdateActions].sort()).toEqual([...goIds].sort());
  });
});
