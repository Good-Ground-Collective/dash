import { describe, expect, it } from 'vitest';

import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';
import { RecordingLineWriter } from '#src/run/__tests__/support/recording-line-writer.ts';
import { RestrictionNotAppliedError } from '#src/run/errors.ts';
import { LineRestrictionConfirmation } from '#src/run/services/restriction-confirmation/line-restriction-confirmation.ts';

const starts = new StartLines();
const restrictedStart = starts.parsed({
  protocol: 2,
  restriction: { disablePlugins: ['noise@acme'], onlyMcpServers: {} },
});
const options = {
  strictMcpConfig: true,
  settings: { enabledPlugins: { 'noise@acme': false } },
  mcpServers: { 'plugin:dash-heartbeats:dash': { command: 'mcp.sh' } },
};

describe('LineRestrictionConfirmation', () => {
  it('names what the options turn off and load, not what was asked', () => {
    const writer = new RecordingLineWriter();
    const service = new LineRestrictionConfirmation({ writer });

    service.confirm(restrictedStart, options);

    expect(writer.lines).toEqual([
      {
        type: 'restriction.applied',
        disabledPlugins: ['noise@acme'],
        mcpServers: ['plugin:dash-heartbeats:dash'],
      },
    ]);
  });

  it('writes nothing for a run with no restriction', () => {
    const writer = new RecordingLineWriter();
    const service = new LineRestrictionConfirmation({ writer });

    service.confirm(starts.parsed(), options);

    expect(writer.lines).toEqual([]);
  });

  it('confirms nothing for options that also load other MCP servers', () => {
    const writer = new RecordingLineWriter();
    const service = new LineRestrictionConfirmation({ writer });

    expect(() => {
      service.confirm(restrictedStart, {
        ...options,
        strictMcpConfig: false,
      });
    }).toThrow(RestrictionNotAppliedError);
    expect(writer.lines).toEqual([]);
  });
});
