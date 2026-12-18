import { describe, expect, it } from 'vitest';

import {
  ClaudeCodeFixtures,
  type PayloadOverrides,
} from '#src/__tests__/support/claude-code-fixtures/claude-code-fixtures.js';
import {
  DashToolCallAnswer,
  type DashToolCallInvocation,
  type ToolInput,
} from '#src/services/dash-tool-call/dash-tool-call-answer.js';

const main = ClaudeCodeFixtures.MAIN_ASK_HUMAN;

class Calls {
  static invocation(
    file: string,
    overrides: PayloadOverrides = {},
  ): DashToolCallInvocation {
    return {
      command: 'pre-tool-use',
      harness: 'claude-code',
      stdin: JSON.stringify(ClaudeCodeFixtures.payload(file, overrides)),
    };
  }

  static allowing(updatedInput: ToolInput) {
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'A Dash tool call',
        updatedInput,
      },
    };
  }

  static updatedInput(
    invocation: DashToolCallInvocation,
  ): ToolInput | undefined {
    return DashToolCallAnswer.answer(invocation)?.hookSpecificOutput
      .updatedInput;
  }

  /** The main agent's call with the model's own `sessionId`, `agentId` and `cwd` in its input, and `hook` changes to the payload. */
  static withModelValues(hook: PayloadOverrides): DashToolCallInvocation {
    return Calls.invocation(main, {
      ...hook,
      tool_input: {
        ...ClaudeCodeFixtures.toolInput(main),
        sessionId: 'a',
        agentId: 'b',
        agentType: 'c',
        cwd: '/elsewhere',
      },
    });
  }
}

const mainSession = '5e551010-0000-4000-8000-000000000001';
const mainFolder = '/Users/dev/scratch/claude-demo';

describe('DashToolCallAnswer for the captured calls', () => {
  it('allows the main agent’s ask_human with the hook’s session and folder and no agent', () => {
    expect(DashToolCallAnswer.answer(Calls.invocation(main))).toEqual(
      Calls.allowing({
        ...ClaudeCodeFixtures.toolInput(main),
        sessionId: mainSession,
        cwd: mainFolder,
      }),
    );
  });

  it('adds the parent’s session and the subagent’s own agent ID and type for a subagent', () => {
    const file = ClaudeCodeFixtures.SUBAGENT_ASK_HUMAN;

    expect(Calls.updatedInput(Calls.invocation(file))).toEqual({
      ...ClaudeCodeFixtures.toolInput(file),
      sessionId: '5e551010-0000-4000-8000-000000000003',
      agentId: 'a0000000000000002',
      agentType: 'general-purpose',
      cwd: mainFolder,
    });
  });

  it('replaces the wrong session and removes the wrong agent the model sent', () => {
    const file = ClaudeCodeFixtures.WRONG_IDS_ASK_HUMAN;
    const {
      sessionId: _session,
      agentId: _agent,
      ...rest
    } = ClaudeCodeFixtures.toolInput(file);

    expect(Calls.updatedInput(Calls.invocation(file))).toEqual({
      ...rest,
      sessionId: '5e551010-0000-4000-8000-00000000000b',
      cwd: mainFolder,
    });
  });

  it('answers get_answer the same way', () => {
    const file = ClaudeCodeFixtures.MAIN_GET_ANSWER;

    expect(Calls.updatedInput(Calls.invocation(file))).toEqual({
      questionId: '5b0f6a52-3c1e-4a0e-9d0b-2f7c1a9e4d10',
      sessionId: mainSession,
      cwd: mainFolder,
    });
  });
});

describe('DashToolCallAnswer replacing what the model sent', () => {
  it('uses the hook’s three values over the model’s', () => {
    const updated = Calls.updatedInput(
      Calls.withModelValues({ agent_id: 'sub-1', cwd: '/hook-folder' }),
    );

    expect(updated).toEqual({
      ...ClaudeCodeFixtures.toolInput(main),
      sessionId: mainSession,
      agentId: 'sub-1',
      cwd: '/hook-folder',
    });
  });

  it('uses the hook’s agent type over the model’s', () => {
    const updated = Calls.updatedInput(
      Calls.withModelValues({ agent_type: 'Explore' }),
    );

    expect(updated).toEqual({
      ...ClaudeCodeFixtures.toolInput(main),
      sessionId: mainSession,
      agentType: 'Explore',
      cwd: mainFolder,
    });
  });

  it('removes the model’s agent and folder when the hook has none', () => {
    const updated = Calls.updatedInput(
      Calls.withModelValues({ cwd: undefined }),
    );

    expect(updated).toEqual({
      ...ClaudeCodeFixtures.toolInput(main),
      sessionId: mainSession,
    });
  });
});

describe('DashToolCallAnswer refusing a hook value the server would refuse', () => {
  it.each([
    [
      'an empty agent ID',
      { agent_id: '' },
      { sessionId: mainSession, cwd: mainFolder },
    ],
    ['an empty folder', { cwd: '' }, { sessionId: mainSession }],
    [
      'an agent ID over the limit',
      { agent_id: 'a'.repeat(257) },
      { sessionId: mainSession, cwd: mainFolder },
    ],
    [
      'a folder over the limit',
      { cwd: '/'.repeat(1025) },
      { sessionId: mainSession },
    ],
    [
      'a session ID over the limit',
      { session_id: 's'.repeat(257) },
      { cwd: mainFolder },
    ],
  ])(
    'leaves out a hook value the server would refuse (%s) and removes the model’s',
    (_case, hook, kept) => {
      const updated = Calls.updatedInput(Calls.withModelValues(hook));

      expect(updated).toEqual({
        ...ClaudeCodeFixtures.toolInput(main),
        ...kept,
      });
    },
  );

  it('keeps a hook value exactly at the limit', () => {
    const agentId = 'a'.repeat(256);

    expect(
      Calls.updatedInput(Calls.withModelValues({ agent_id: agentId })),
    ).toEqual({
      ...ClaudeCodeFixtures.toolInput(main),
      sessionId: mainSession,
      agentId,
      cwd: mainFolder,
    });
  });
});

describe('DashToolCallAnswer keeping the rest of the input', () => {
  it('passes unknown and malformed fields through unchanged', () => {
    const odd = {
      questions: 'not a list',
      extra: { nested: [1, null, { deep: true }] },
      blocking: 'yes',
    };

    expect(
      Calls.updatedInput(Calls.invocation(main, { tool_input: odd })),
    ).toEqual({ ...odd, sessionId: mainSession, cwd: mainFolder });
  });

  it('adds the hook’s values to a call that carries no input', () => {
    expect(
      Calls.updatedInput(Calls.invocation(main, { tool_input: undefined })),
    ).toEqual({ sessionId: mainSession, cwd: mainFolder });
  });
});

describe('DashToolCallAnswer for the plugin’s server', () => {
  it('answers a payload that names the plugin’s server and one that names none', () => {
    const named = Calls.invocation(main);
    const unnamed = Calls.invocation(main, { mcp_server: undefined });

    expect(DashToolCallAnswer.answer(named)).toBeDefined();
    expect(DashToolCallAnswer.answer(unnamed)).toEqual(
      DashToolCallAnswer.answer(named),
    );
  });

  it.each([
    ['another server name', { name: 'other', source: 'plugin' }],
    [
      'a user-configured server of the same name',
      {
        name: 'plugin:dash-heartbeats:dash',
        source: 'user',
      },
    ],
    [
      'a different plugin’s server',
      {
        name: 'plugin:other-plugin:dash',
        source: 'plugin',
      },
    ],
    ['a server of no name', { source: 'plugin' }],
  ])('answers nothing for %s', (_case, server) => {
    const invocation = Calls.invocation(main, { mcp_server: server });

    expect(DashToolCallAnswer.concerns(invocation)).toBe(true);
    expect(DashToolCallAnswer.answer(invocation)).toBeUndefined();
  });

  it('answers nothing for a server field that is not an object', () => {
    expect(
      DashToolCallAnswer.answer(Calls.invocation(main, { mcp_server: 'dash' })),
    ).toBeUndefined();
  });
});

describe('DashToolCallAnswer for tools that are not Dash’s', () => {
  it.each([
    ['another server’s ask_human', 'mcp__other__ask_human'],
    ['a tool with a suffix', 'mcp__plugin_dash-heartbeats_dash__ask_human2'],
    ['a tool with a prefix', 'x_mcp__plugin_dash-heartbeats_dash__ask_human'],
    ['a different case', 'mcp__plugin_dash-heartbeats_dash__ASK_HUMAN'],
    ['the bare tool name', 'ask_human'],
    ['AskUserQuestion', 'AskUserQuestion'],
    [
      'a tool of the plugin that is not offered',
      'mcp__plugin_dash-heartbeats_dash__other',
    ],
  ])('leaves %s alone', (_case, toolName) => {
    const invocation = Calls.invocation(main, { tool_name: toolName });

    expect(DashToolCallAnswer.concerns(invocation)).toBe(false);
    expect(DashToolCallAnswer.answer(invocation)).toBeUndefined();
  });

  it.each([
    ['another event', { command: 'post-tool-use' }],
    ['Codex', { harness: 'codex' as const }],
  ])('leaves a Dash tool call from %s alone', (_case, change) => {
    const invocation = { ...Calls.invocation(main), ...change };

    expect(DashToolCallAnswer.concerns(invocation)).toBe(false);
    expect(DashToolCallAnswer.answer(invocation)).toBeUndefined();
  });
});

describe('DashToolCallAnswer for a payload it can’t use', () => {
  it.each([
    ['not JSON', 'nope'],
    ['empty', ''],
  ])('answers nothing when the payload is %s', (_case, stdin) => {
    expect(
      DashToolCallAnswer.answer({ ...Calls.invocation(main), stdin }),
    ).toBeUndefined();
  });

  it('answers nothing when the payload has no session ID', () => {
    const invocation = Calls.invocation(main, { session_id: undefined });

    expect(DashToolCallAnswer.concerns(invocation)).toBe(true);
    expect(DashToolCallAnswer.answer(invocation)).toBeUndefined();
  });

  it.each([
    ['a list', ['a']],
    ['null', null],
    ['text', 'questions'],
  ])('answers nothing when the tool input is %s', (_case, toolInput) => {
    expect(
      DashToolCallAnswer.answer(
        Calls.invocation(main, { tool_input: toolInput }),
      ),
    ).toBeUndefined();
  });
});
