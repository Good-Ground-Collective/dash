import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

const payloadSchema = z.record(z.string(), z.json());

/** A captured payload's fields, each as the JSON Claude Code sent. */
export type ClaudeCodePayload = z.output<typeof payloadSchema>;

/** Fields to set on a captured payload; a field set to `undefined` is left out of it. */
export type PayloadOverrides = {
  [field: string]: ClaudeCodePayload[string] | undefined;
};

/** The real hook payloads captured from Claude Code, kept as recorded, one file per hook call. */
export class ClaudeCodeFixtures {
  static readonly DIRECTORY = fileURLToPath(
    new URL('../../fixtures/claude-code/', import.meta.url),
  );

  /** The main agent's `PreToolUse` for `ask_human`: no `agent_id`. */
  static readonly MAIN_ASK_HUMAN = 'redirect/03-PreToolUse-ask_human.json';

  /** The main agent's `PreToolUse` for `get_answer`. */
  static readonly MAIN_GET_ANSWER = 'redirect/05-PreToolUse-get_answer.json';

  /** A subagent's `PreToolUse` for `ask_human`: the parent's `session_id` and the subagent's own `agent_id`. */
  static readonly SUBAGENT_ASK_HUMAN = 'subagent/01-PreToolUse-ask_human.json';

  /** A `PreToolUse` for `ask_human` whose input carries a wrong `sessionId` and `agentId` the model made up. */
  static readonly WRONG_IDS_ASK_HUMAN =
    'wrong-session-id/01-PreToolUse-ask_human.json';

  /** The `PreToolUse` of an `AskUserQuestion` the owner answered in the terminal by picking an option. */
  static readonly TERMINAL_OPTION_PRE =
    'terminal-answer/pre-tool-use-option.json';

  /** The `PostToolUse` of that call, `tool_response.answers` holding the label picked. */
  static readonly TERMINAL_OPTION_POST =
    'terminal-answer/post-tool-use-option.json';

  /** The `PreToolUse` of an `AskUserQuestion` the owner answered in the terminal with free text. */
  static readonly TERMINAL_FREE_TEXT_PRE =
    'terminal-answer/pre-tool-use-free-text.json';

  /** The `PostToolUse` of that call, `tool_response.answers` holding the text typed. */
  static readonly TERMINAL_FREE_TEXT_POST =
    'terminal-answer/post-tool-use-free-text.json';

  /** A payload with its fields as Claude Code sent them, optionally changed by `overrides`. */
  static payload(
    file: string,
    overrides: PayloadOverrides = {},
  ): ClaudeCodePayload {
    const recorded = payloadSchema.parse(
      JSON.parse(
        readFileSync(path.join(ClaudeCodeFixtures.DIRECTORY, file), 'utf8'),
      ),
    );

    return payloadSchema.parse(
      Object.fromEntries(
        Object.entries({ ...recorded, ...overrides }).filter(
          ([, value]) => value !== undefined,
        ),
      ),
    );
  }

  /** The payload's `tool_input`, as the model sent it. */
  static toolInput(file: string): ClaudeCodePayload {
    return payloadSchema.parse(ClaudeCodeFixtures.payload(file)['tool_input']);
  }
}
