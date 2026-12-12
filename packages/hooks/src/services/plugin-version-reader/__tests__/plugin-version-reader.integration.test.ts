import { afterEach, describe, expect, it } from 'vitest';

import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';

let state: ScratchState;

class Payloads {
  static for(command: 'user-prompt-submit') {
    return RecordedPayloads.for(command, {
      cwd: state.directory,
      transcriptPath: 'unused',
    });
  }
}

afterEach(async () => {
  await state.remove();
});

describe('FileHeartbeatHook plugin version', () => {
  it('reports the plugin version of the folder the hook runs from', async () => {
    state = new ScratchState(
      '/home/me/.claude/plugins/cache/dash/dash-heartbeats/1.20.0',
    );

    const heartbeat = await state.run(
      'user-prompt-submit',
      Payloads.for('user-prompt-submit'),
    );

    expect(heartbeat?.payload.plugin).toEqual({
      id: 'dash-heartbeats@dash',
      version: '1.20.0',
    });
  });

  it('leaves the plugin out when the folder cannot be read', async () => {
    state = new ScratchState();
    const heartbeat = await state.run(
      'user-prompt-submit',
      Payloads.for('user-prompt-submit'),
    );

    expect(heartbeat?.payload.plugin).toBeUndefined();
  });
});
