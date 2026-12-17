import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ClaudeCodeFixtures } from '#src/__tests__/support/claude-code-fixtures/claude-code-fixtures.js';
import { DashToolNames } from '#src/services/dash-tool-call/dash-tool-names.js';

const hooksFileSchema = z.object({
  hooks: z.object({
    PreToolUse: z.array(z.object({ matcher: z.string() })),
  }),
});

const registrations = [
  ['the npm package', '../../../../hooks/hooks.json'],
  [
    'the Claude Code plugin',
    '../../../../../../plugins/dash-heartbeats/hooks/hooks.json',
  ],
] as const;

describe('DashToolNames', () => {
  it('lists the three Dash tools as Claude Code names them for the plugin', () => {
    expect(DashToolNames.ALL).toEqual([
      'mcp__plugin_dash-heartbeats_dash__ask_human',
      'mcp__plugin_dash-heartbeats_dash__get_answer',
      'mcp__plugin_dash-heartbeats_dash__publish_artifact',
    ]);
  });

  it('names the tool and the server the way Claude Code recorded them', () => {
    const recorded = ClaudeCodeFixtures.payload(
      ClaudeCodeFixtures.MAIN_ASK_HUMAN,
    );

    expect(recorded['tool_name']).toBe(DashToolNames.ALL[0]);
    expect(recorded['mcp_server']).toEqual(DashToolNames.PLUGIN_SERVER);
  });

  it.each(registrations)(
    'is what the one PreToolUse matcher names besides AskUserQuestion, in %s',
    async (_name, file) => {
      const { hooks } = hooksFileSchema.parse(
        JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8')),
      );

      expect(hooks.PreToolUse.map(({ matcher }) => matcher)).toEqual([
        ['AskUserQuestion', ...DashToolNames.ALL].join('|'),
      ]);
    },
  );
});
