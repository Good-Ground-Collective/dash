import { readdir } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import {
  type ClaudeCodePayload,
  ClaudeCodeFixtures,
  type PayloadOverrides,
} from '#src/__tests__/support/claude-code-fixtures/claude-code-fixtures.js';
import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';

const hookOutputSchema = z.object({
  hookSpecificOutput: z.object({
    hookEventName: z.literal('PreToolUse'),
    permissionDecision: z.literal('allow'),
    updatedInput: z.record(z.string(), z.json()),
  }),
});

const folder = {
  name: 'checkout',
  branch: 'feat/layout',
  remote: 'git@github.com:acme/settings.git',
};

const mainSession = '5e551010-0000-4000-8000-000000000001';
const subagentSession = '5e551010-0000-4000-8000-000000000003';

let scratch: ToolServerScratch;

class HookCall {
  /** The real `dash-hooks pre-tool-use` for a captured payload, as Claude Code runs it. */
  static run(
    file: string,
    overrides: PayloadOverrides = {},
    args: string[] = ['pre-tool-use'],
  ) {
    return HookProcess.run({
      stateDirectory: scratch.state.directory,
      command: 'pre-tool-use',
      args,
      stdin: JSON.stringify(ClaudeCodeFixtures.payload(file, overrides)),
      env: { AGENTIC_STATE_DIR: scratch.state.config.mailboxRoot },
    });
  }

  /** The captured input with `blocking`, which the real tool requires and the capture's stand-in tool did not. */
  static modelInput(file: string): ClaudeCodePayload {
    return { ...ClaudeCodeFixtures.toolInput(file), blocking: true };
  }

  /** What the tool server receives once Claude Code has applied the hook's `updatedInput`. */
  static async updatedInput(
    file: string,
    overrides: PayloadOverrides = {},
  ): Promise<ClaudeCodePayload> {
    const run = await HookCall.run(file, {
      tool_input: HookCall.modelInput(file),
      ...overrides,
    });

    expect(run.code).toBe(0);
    return hookOutputSchema.parse(JSON.parse(run.stdout)).hookSpecificOutput
      .updatedInput;
  }
}

beforeEach(() => {
  scratch = new ToolServerScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('dash-hooks pre-tool-use answering a Dash tool call', () => {
  it('prints the allow answer with the hook’s session and folder, and writes nothing else', async () => {
    const run = await HookCall.run(ClaudeCodeFixtures.MAIN_ASK_HUMAN);

    expect(run.code).toBe(0);
    expect(run.stderr).toBe('');
    expect(JSON.parse(run.stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'A Dash tool call',
        updatedInput: {
          ...ClaudeCodeFixtures.toolInput(ClaudeCodeFixtures.MAIN_ASK_HUMAN),
          sessionId: mainSession,
          cwd: '/Users/dev/scratch/claude-demo',
        },
      },
    });
    expect(await readdir(scratch.state.directory)).toEqual([]);
  });

  it('prints nothing for the same call under the Codex harness', async () => {
    const run = await HookCall.run(ClaudeCodeFixtures.MAIN_ASK_HUMAN, {}, [
      'pre-tool-use',
      '--harness',
      'codex',
    ]);

    expect(run).toEqual({ code: 0, stdout: '', stderr: '' });
  });

  it('prints nothing for a payload that is not JSON, and exits 0', async () => {
    const run = await HookProcess.run({
      stateDirectory: scratch.state.directory,
      command: 'pre-tool-use',
      stdin: 'not json',
    });

    expect(run).toEqual({ code: 0, stdout: '', stderr: '' });
  });
});

describe('dash-hooks pre-tool-use for a Dash tool call that carries questions', () => {
  let asking: AskScenario;

  beforeEach(async () => {
    asking = new AskScenario();
    await asking.setUp();
    await asking.setRole('orchestrator');
    await asking.setAway(true);
  });

  afterEach(async () => {
    await asking.remove();
  });

  it('never routes it to Dash or records it as a question, even in an orchestrator session with “I’m away” on', async () => {
    const run = await HookProcess.run({
      stateDirectory: asking.state.directory,
      command: 'pre-tool-use',
      stdin: asking.stdin({
        toolName: 'mcp__plugin_dash-heartbeats_dash__ask_human',
      }),
      env: { AGENTIC_STATE_DIR: asking.state.config.mailboxRoot },
    });

    expect(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision).toBe(
      'allow',
    );
    expect(await asking.outbox()).toEqual({ questions: [], answers: [] });
    expect(await asking.state.heartbeats(AskScenario.SESSION)).toEqual([]);
    expect(await readdir(asking.state.directory)).not.toContain('relay.pid');
  });

  it('still routes a plain AskUserQuestion for the same session', async () => {
    const running = asking.runProcess();
    const id = await asking.waitForQuestionId();
    await asking.answerWith(id, [
      { question: 'Pick a color', selected: ['Green'] },
      { question: 'Pick toppings', selected: ['Cheese'] },
    ]);

    expect((await running).stdout).toContain('Answered in Dash');
    expect(await asking.state.heartbeats(AskScenario.SESSION)).toHaveLength(1);
  });
});

describe('a captured Dash tool call through the hook and into the tool server', () => {
  it('files the question under the new session after /clear, not the one the server started with', async () => {
    const server = scratch.startServer({
      CLAUDE_CODE_SESSION_ID: 'before-clear-session',
    });
    await server.initialize();

    await server.callTool(
      'ask_human',
      await HookCall.updatedInput(ClaudeCodeFixtures.MAIN_ASK_HUMAN),
    );

    expect(await scratch.outboxNames('before-clear-session')).toEqual([]);
    const [question, ...others] = await scratch.questions(mainSession);
    expect(others).toEqual([]);
    expect(question!.payload.agentId).toBeUndefined();
  });

  it('files a subagent’s question under the parent’s session with its own agent ID', async () => {
    const server = scratch.startServer({
      CLAUDE_CODE_SESSION_ID: 'before-clear-session',
    });
    await server.initialize();

    await server.callTool(
      'ask_human',
      await HookCall.updatedInput(ClaudeCodeFixtures.SUBAGENT_ASK_HUMAN),
    );

    const [question] = await scratch.questions(subagentSession);
    expect(question!.payload.sessionId).toBe(subagentSession);
    expect(question!.payload.agentId).toBe('a0000000000000002');
  });
});

describe('a captured Dash tool call with the model’s own values, through the hook and into the tool server', () => {
  it('ignores the wrong session and agent the model made up', async () => {
    const server = scratch.startServer();
    await server.initialize();

    await server.callTool(
      'ask_human',
      await HookCall.updatedInput(ClaudeCodeFixtures.WRONG_IDS_ASK_HUMAN),
    );

    expect(await scratch.outboxNames('wrong-session')).toEqual([]);
    const [question] = await scratch.questions(
      '5e551010-0000-4000-8000-00000000000b',
    );
    expect(question!.payload.agentId).toBeUndefined();
  });

  it('carries the folder’s repository and branch and the running mission’s epic', async () => {
    const cwd = await scratch.repository(folder);
    await new FileMissionScopeStore({
      config: scratch.state.config,
    }).record({
      sessionId: mainSession,
      harness: 'claude-code',
      kind: 'epic',
      id: '978',
      cwd,
      repository: 'acme/settings',
      startedAt: '2026-12-16T10:00:00.000Z',
    });
    const server = scratch.startServer({
      CLAUDE_CODE_SESSION_ID: 'before-clear-session',
    });
    await server.initialize();

    await server.callTool(
      'ask_human',
      await HookCall.updatedInput(ClaudeCodeFixtures.MAIN_ASK_HUMAN, { cwd }),
    );

    const [question] = await scratch.questions(mainSession);
    expect(question!.payload.links).toEqual({
      repository: 'acme/settings',
      branch: 'feat/layout',
      epic: 'acme/settings#978',
    });
  });
});

describe('a Dash tool call the hook added nothing to', () => {
  it('files the question under the session the server started in', async () => {
    const server = scratch.startServer({
      CLAUDE_CODE_SESSION_ID: 'startup-session',
    });
    await server.initialize();

    await server.callTool(
      'ask_human',
      HookCall.modelInput(ClaudeCodeFixtures.MAIN_ASK_HUMAN),
    );

    expect(await scratch.questions('startup-session')).toHaveLength(1);
  });
});
