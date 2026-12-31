import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AnswerFiles } from '#src/__tests__/support/answer-files/answer-files.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';

const call = {
  context: 'Choosing the settings layout.',
  blocking: true,
  questions: ToolServerScratch.QUESTIONS,
};

let scratch: ToolServerScratch;

beforeEach(() => {
  scratch = new ToolServerScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('dash-hooks mcp offering the tools', () => {
  it('serves the Dash tools to a client over stdio', async () => {
    const server = scratch.startServer();

    const { serverInfo } = await server.initialize();
    const tools = await server.listTools();

    expect(serverInfo.name).toBe('dash');
    expect(tools.map(({ name }) => name)).toEqual([
      'ask_human',
      'get_answer',
      'publish_artifact',
      'remember',
      'recall',
      'add_service',
      'report_issue',
    ]);
    expect(await server.stop()).toBe(0);
  });

  it("writes one agent.question to the session's outbox and returns its ID without waiting", async () => {
    const server = scratch.startServer();
    await server.initialize();

    const reply = await server.callTool('ask_human', {
      ...call,
      sessionId: 'hook-session',
      agentId: 'agent-1',
    });

    const [question, ...others] = await scratch.questions('hook-session');
    expect(others).toEqual([]);
    expect(reply.structuredContent).toEqual({ questionId: question!.id });
    expect(question!.payload).toMatchObject({
      sessionId: 'hook-session',
      agentId: 'agent-1',
      harness: 'claude-code',
    });
    expect(reply.content[0]!.text).toContain(
      `dash-hooks await ${question!.id}`,
    );
  });

  it('files a question under the session the server started in when the call names none', async () => {
    const server = scratch.startServer({
      CLAUDE_CODE_SESSION_ID: 'startup-session',
    });
    await server.initialize();

    await server.callTool('ask_human', call);

    expect(await scratch.questions('startup-session')).toHaveLength(1);
  });
});

describe('dash-hooks mcp reading answers', () => {
  it('says a question is open, then returns its answer every time it is asked', async () => {
    const server = scratch.startServer();
    await server.initialize();
    const asked = { questionId: AnswerFiles.QUESTION_ID };

    const open = await server.callTool('get_answer', asked);
    const file = await new AnswerFiles(scratch.state.config.mailboxRoot).write(
      'session-a',
    );
    const first = await server.callTool('get_answer', asked);
    const second = await server.callTool('get_answer', asked);

    expect(open.structuredContent).toEqual({ status: 'open' });
    expect(first.structuredContent).toMatchObject({
      status: 'closed',
      answer: { questionId: AnswerFiles.QUESTION_ID, outcome: 'answered' },
    });
    expect(second).toEqual(first);
    expect(await readFile(file, 'utf8')).toBe(AnswerFiles.ANSWER);
  });
});

describe('dash-hooks mcp refusing and failing', () => {
  it('lists every problem of an invalid ask_human and writes nothing', async () => {
    const server = scratch.startServer({
      CLAUDE_CODE_SESSION_ID: 'startup-session',
    });
    await server.initialize();

    const reply = await server.callTool('ask_human', {
      ...call,
      context: '',
      questions: [
        {
          ...call.questions[0],
          options: [{ label: 'Tabs' }, { label: 'Tabs' }],
        },
      ],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'context: Too small: expected string to have >=1 characters',
          'questions.0.options.1.label: Question 1: the option “Tabs” is listed more than once.',
        ],
      }),
    );
    expect(await scratch.outboxNames('startup-session')).toEqual([]);
  });

  it('writes nothing but protocol messages to stdout, and failures to hooks.log', async () => {
    const server = scratch.startServer({
      CLAUDE_CODE_SESSION_ID: 'startup-session',
    });
    await server.initialize();
    await new AnswerFiles(scratch.state.config.mailboxRoot).write(
      'startup-session',
      'not json',
    );

    await server.listTools();
    await server.callTool('ask_human', call);
    await server.callTool('ask_human', { ...call, questions: [] });
    await server.callTool('get_answer', {
      questionId: AnswerFiles.QUESTION_ID,
    });
    await server.stop();

    expect(server.stdoutLines.map((line) => JSON.parse(line).jsonrpc)).toEqual([
      '2.0',
      '2.0',
      '2.0',
      '2.0',
      '2.0',
    ]);
    expect(server.stderr).toBe('');
    expect(await scratch.state.log()).toMatch(
      /get_answer pid=\d+ UnreadableAnswerError/,
    );
  });
});

const layout = ToolServerScratch.QUESTIONS[0]!;

const artifactId = AnswerFiles.QUESTION_ID;

const overLimitsCall = {
  context: ['Choosing', 'a', 'layout'],
  blocking: 'yes',
  links: { ticket: [] },
  artifacts: [{ artifactId }, { artifactId: 'x' }, {}, 7, { artifactId }],
  questions: [
    layout,
    { header: 'Second', options: 'x' },
    {
      question: 'Third?',
      header: '',
      recommended: 'Grid',
      options: [
        { label: 'Tabs' },
        { label: 'Sidebar', description: [] },
        { label: 'Tabs' },
        { label: 'Other' },
        { label: 'List', variant: { artifactId: 'x', key: 'a b' } },
      ],
    },
    'Fourth?',
    { ...layout, multiSelect: 'no' },
  ],
};

describe('dash-hooks mcp refusing a call with lists over their limits', () => {
  it('lists the problems of every entry at its own index, each once, with the cross-field problems', async () => {
    const server = scratch.startServer({
      CLAUDE_CODE_SESSION_ID: 'startup-session',
    });
    await server.initialize();

    const reply = await server.callTool('ask_human', overLimitsCall);

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'links.ticket: Invalid input: expected string, received array',
          'artifacts: Too big: expected array to have <=4 items',
          'artifacts.1.artifactId: Invalid UUID',
          'artifacts.2.artifactId: Invalid input: expected string, received undefined',
          'artifacts.3: Invalid input: expected object, received number',
          'context: Invalid input: expected string, received array',
          'questions: Too big: expected array to have <=4 items',
          'questions.1.question: Invalid input: expected string, received undefined',
          'questions.1.options: Invalid input: expected array, received string',
          'questions.2.header: Too small: expected string to have >=1 characters',
          'questions.2.options: Too big: expected array to have <=4 items',
          'questions.2.options.1.description: Invalid input: expected string, received array',
          'questions.2.options.4.variant.artifactId: Invalid UUID',
          'questions.2.options.4.variant.key: Invalid string: must match pattern /^[A-Za-z0-9_-]+$/',
          'questions.3: Invalid input: expected object, received string',
          'questions.4.multiSelect: Invalid input: expected boolean, received string',
          'blocking: Invalid input: expected boolean, received string',
          `artifacts.4.artifactId: Artifact ${artifactId} is listed more than once.`,
          'questions.2.recommended: Question 3: the recommended answer “Grid” is not one of its options.',
          'questions.4.question: Question 5 repeats the text of question 1.',
          'questions.2.options.2.label: Question 3: the option “Tabs” is listed more than once.',
          'questions.2.options.3.label: Question 3: the option “Other” is not allowed, because free text is always offered as “Other”.',
        ],
      }),
    );
    expect(await scratch.outboxNames('startup-session')).toEqual([]);
  });
});

describe('dash-hooks mcp starting the relay', () => {
  it('starts the relay, which carries the question to Dash', async () => {
    const ingest = await FakeIngest.start();
    try {
      const server = scratch.startServer(HookProcess.relayEnv(ingest.url));
      await server.initialize();

      const reply = await server.callTool('ask_human', {
        ...call,
        sessionId: 'hook-session',
      });

      const questionId = reply.structuredContent?.['questionId'];
      await RealWait.until(
        () => ingest.mailboxIds.includes(String(questionId)),
        'the relay to deliver the question',
      );
      expect(ingest.mailboxIds).toEqual([questionId]);
    } finally {
      await ingest.stop();
    }
  });
});

describe('dash-hooks mcp that cannot read its configuration', () => {
  it('logs why to hooks.log, prints nothing to stdout and exits 1', async () => {
    const server = scratch.startServer({
      HOME: 'relative-home',
      AGENTIC_STATE_DIR: '',
    });

    const code = await server.stop();

    expect(code).toBe(1);
    expect(server.stdoutLines).toEqual([]);
    expect(await scratch.state.log()).toMatch(/mcp pid=\d+ MailboxPathError/);
  });
});

describe('dash-hooks mcp with no state directory it can use', () => {
  it('prints one line to stderr, nothing to stdout and exits 1', async () => {
    const run = await new Promise<{
      code: number | null;
      stdout: string;
      stderr: string;
    }>((resolve) => {
      const child = execFile(
        process.execPath,
        [...HookProcess.ARGS, 'mcp'],
        { env: { HOME: 'relative-home' }, cwd: scratch.state.directory },
        (_error, stdout, stderr) => {
          resolve({ code: child.exitCode, stdout, stderr });
        },
      );

      child.stdin?.end();
    });

    expect(run.code).toBe(1);
    expect(run.stdout.split('\n').filter(Boolean)).toEqual([]);
    expect(run.stderr).toBe(
      'dash-hooks mcp could not start: the state directory is not an absolute path\n',
    );
  });
});
