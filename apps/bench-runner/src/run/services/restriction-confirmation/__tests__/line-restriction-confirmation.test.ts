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

describe('LineRestrictionConfirmation in a box', () => {
  const boxedStart = (disablePlugins: string[]) =>
    starts.parsed({
      protocol: 2,
      restriction: { disablePlugins, onlyMcpServers: {} },
      boxed: { pluginPaths: [] },
    });
  const turningOff = (enabledPlugins: Record<string, boolean>) => ({
    ...options,
    settings: { enabledPlugins },
  });

  it.each([
    [
      'the image copies it added',
      ['noise@acme'],
      { 'noise@acme': false, 'noise@inline': false },
    ],
    [
      'an image copy the daemon asked for',
      ['noise@acme', 'noise@inline'],
      { 'noise@acme': false, 'noise@inline': false },
    ],
    [
      'a copy of heartbeats, which stays on',
      ['dash-heartbeats@other'],
      { 'dash-heartbeats@other': false, 'dash-heartbeats@inline': true },
    ],
  ])('names what was asked, given %s', (_name, asked, enabledPlugins) => {
    const writer = new RecordingLineWriter();
    const service = new LineRestrictionConfirmation({ writer });

    service.confirm(boxedStart(asked), turningOff(enabledPlugins));

    expect(writer.lines).toEqual([
      expect.objectContaining({ disabledPlugins: asked }),
    ]);
  });

  it.each([
    ['missing', { 'noise@acme': false }],
    ['on', { 'noise@acme': false, 'noise@inline': true }],
  ])('refuses options where an image copy is %s', (_name, enabledPlugins) => {
    const writer = new RecordingLineWriter();
    const service = new LineRestrictionConfirmation({ writer });
    const start = boxedStart(['noise@acme']);

    expect(() => {
      service.assertApplied(start, turningOff(enabledPlugins));
    }).toThrow(RestrictionNotAppliedError);
    expect(() => {
      service.confirm(start, turningOff(enabledPlugins));
    }).toThrow(RestrictionNotAppliedError);
    expect(writer.lines).toEqual([]);
  });
});
