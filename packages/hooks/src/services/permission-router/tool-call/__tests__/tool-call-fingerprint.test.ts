import { describe, expect, it } from 'vitest';

import type { JsonValue } from '#src/services/permission-router/tool-call/json-value.js';
import { ToolCallFingerprint } from '#src/services/permission-router/tool-call/tool-call-fingerprint.js';
import { toolCallInputSchema } from '#src/services/permission-router/tool-call/tool-call-input.js';

class Calls {
  static with(
    overrides: {
      tool_name?: string;
      tool_input?: Record<string, JsonValue>;
      cwd?: string;
      agent_id?: string;
      tool_use_id?: string;
      tool_response?: Record<string, JsonValue>;
    } = {},
  ) {
    return toolCallInputSchema.parse(
      JSON.stringify({
        session_id: 's',
        tool_name: 'Bash',
        tool_input: {
          command: 'ls',
          nested: { b: 1, a: [1, { d: 2, c: 3 }] },
        },
        cwd: '/work',
        ...overrides,
      }),
    );
  }
}

describe('ToolCallFingerprint', () => {
  it('is the same for the same call, whatever order its input keys come in', () => {
    expect(ToolCallFingerprint.of(Calls.with())).toBe(
      ToolCallFingerprint.of(
        Calls.with({
          tool_input: {
            nested: { a: [1, { c: 3, d: 2 }], b: 1 },
            command: 'ls',
          },
        }),
      ),
    );
  });

  it('is the same across events, which carry different extra fields', () => {
    expect(ToolCallFingerprint.of(Calls.with())).toBe(
      ToolCallFingerprint.of(
        Calls.with({ tool_response: { stdout: 'x' }, tool_use_id: 't' }),
      ),
    );
  });

  it('is the same when only the working directory differs, as after a Bash cd', () => {
    expect(ToolCallFingerprint.of(Calls.with({ cwd: '/work/sub' }))).toBe(
      ToolCallFingerprint.of(Calls.with()),
    );
  });

  it.each([
    ['tool', { tool_name: 'Edit' }],
    ['input', { tool_input: { command: 'ls -l' } }],
    ['agent', { agent_id: 'sub' }],
    [
      'array order',
      {
        tool_input: { command: 'ls', nested: { a: [{ d: 2, c: 3 }, 1], b: 1 } },
      },
    ],
  ])('differs when the %s differs', (_name, overrides) => {
    expect(ToolCallFingerprint.of(Calls.with(overrides))).not.toBe(
      ToolCallFingerprint.of(Calls.with()),
    );
  });
});
