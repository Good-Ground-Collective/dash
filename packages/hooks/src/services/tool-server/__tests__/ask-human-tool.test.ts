import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import type { UndeliveredReason } from '#src/services/delivery-relay/delivery-relay.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { AskHumanReply } from '#src/services/tool-server/ask-human-reply.js';
import type { AskHumanTool } from '#src/services/tool-server/ask-human-tool.js';

const call = {
  context: 'Choosing the settings layout.',
  blocking: true,
  questions: ToolServerScratch.QUESTIONS,
};

const asking = { startupSessionId: 'startup-session' };

let scratch: ToolServerScratch;

beforeEach(() => {
  scratch = new ToolServerScratch();
});

afterEach(async () => {
  await scratch.remove();
});

/** Asks with a tool and checks the whole reply: the text for the delivery state, and the ID of the one question written. */
class DeliveryReply {
  static async expectFor(props: {
    tool: AskHumanTool;
    undelivered: UndeliveredReason;
  }): Promise<void> {
    const reply = await props.tool.call(call);
    const [question] = await scratch.questions('startup-session');

    expect(reply).toEqual({
      content: [
        {
          type: 'text',
          text: AskHumanReply.text({
            questionId: question!.id,
            undelivered: props.undelivered,
          }),
        },
      ],
      structuredContent: { questionId: question!.id },
    });
  }
}

describe('AskHumanTool filing a question', () => {
  it('writes one agent.question under the session and agent the call names, and returns its ID', async () => {
    const reply = await scratch
      .askTool({ startupSessionId: 'startup-session' })
      .call({ ...call, sessionId: 'hook-session', agentId: 'agent-1' });

    const [question, ...others] = await scratch.questions('hook-session');
    expect(others).toEqual([]);
    expect(question!.payload).toEqual({
      sessionId: 'hook-session',
      agentId: 'agent-1',
      harness: 'claude-code',
      context: call.context,
      questions: [{ ...ToolServerScratch.QUESTIONS[0], multiSelect: false }],
      blocking: true,
    });
    expect(reply).toEqual({
      content: [
        {
          type: 'text',
          text: AskHumanReply.text({
            questionId: question!.id,
            undelivered: 'unconfigured',
          }),
        },
      ],
      structuredContent: { questionId: question!.id },
    });
    expect(await scratch.outboxNames('startup-session')).toEqual([]);
  });

  it('refuses a call that names no session when the server has none either, and writes nothing', async () => {
    const reply = await scratch.askTool().call(call);

    expect(reply).toEqual({
      content: [
        {
          type: 'text',
          text: 'The Dash tool server does not know which session this call belongs to.',
        },
      ],
      isError: true,
    });
    await expect(stat(scratch.state.config.mailboxRoot)).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(await scratch.state.log()).toMatch(
      /ask_human pid=\d+ UnknownSessionError/,
    );
  });
});

describe('AskHumanTool refusing a call', () => {
  it('lists every schema problem and every check problem, and writes nothing', async () => {
    const reply = await scratch.askTool(asking).call({
      ...call,
      context: '',
      questions: [
        { ...call.questions[0], recommended: 'Accordion' },
        { ...call.questions[0], header: 'Layout again' },
      ],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'context: Too small: expected string to have >=1 characters',
          'questions.0.recommended: Question 1: the recommended answer “Accordion” is not one of its options.',
          'questions.1.question: Question 2 repeats the text of question 1.',
        ],
      }),
    );
    expect(await scratch.outboxNames('startup-session')).toEqual([]);
  });

  it('lists the schema problem of a question that has no options', async () => {
    const reply = await scratch.askTool(asking).call({
      ...call,
      questions: [{ question: 'Which layout?', header: 'Layout', options: [] }],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'questions.0.options: Too small: expected array to have >=2 items',
        ],
      }),
    );
  });

  it('refuses a call that is not an object', async () => {
    const reply = await scratch.askTool(asking).call('Which layout?');

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          '(whole call): Invalid input: expected object, received string',
        ],
      }),
    );
  });
});

describe('AskHumanTool carrying actions', () => {
  it('passes actions through to the envelope', async () => {
    const actions = [
      { label: 'Open thread on #1085', url: 'https://github.com/o/r/pull/1' },
    ];

    await scratch.askTool(asking).call({ ...call, actions });

    const [question] = await scratch.questions('startup-session');
    expect(question!.payload.actions).toEqual(actions);
  });

  it('refuses an http action URL and a fifth action', async () => {
    const entry = { label: 'Open', url: 'https://example.com/a' };

    const reply = await scratch.askTool(asking).call({
      ...call,
      actions: [
        { label: 'Open', url: 'http://example.com' },
        entry,
        entry,
        entry,
        entry,
      ],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'actions: Too big: expected array to have <=4 items',
          'actions.0.url: Invalid string: must match pattern /^https:\\/\\/[A-Za-z0-9\\[][!-~]*$/',
        ],
      }),
    );
    expect(await scratch.outboxNames('startup-session')).toEqual([]);
  });
});

describe('AskHumanTool linking the question', () => {
  it('adds the folder’s repository and branch and the running mission’s epic to the links the agent gave', async () => {
    const cwd = await scratch.repository({
      name: 'checkout',
      branch: 'feat/layout',
      remote: 'git@github.com:acme/settings.git',
    });
    await new FileMissionScopeStore({
      config: scratch.state.config,
    }).record({
      sessionId: 'startup-session',
      harness: 'claude-code',
      kind: 'epic',
      id: '978',
      cwd,
      repository: 'acme/settings',
      startedAt: '2026-12-05T10:00:00.000Z',
    });

    await scratch.askTool(asking).call({
      ...call,
      cwd,
      links: { ticket: '#12', branch: 'feat/other' },
    });

    const [question] = await scratch.questions('startup-session');
    expect(question!.payload.links).toEqual({
      repository: 'acme/settings',
      branch: 'feat/other',
      ticket: '#12',
      epic: 'acme/settings#978',
    });
  });

  it('still files the question, with no links, when the mission record is damaged', async () => {
    await mkdir(scratch.state.config.missionsDirectory, { recursive: true });
    await writeFile(
      path.join(scratch.state.config.missionsDirectory, 'startup-session.json'),
      'oops',
    );

    const reply = await scratch.askTool(asking).call(call);

    expect(reply).not.toHaveProperty('isError');
    const [question] = await scratch.questions('startup-session');
    expect(question!.payload.links).toBeUndefined();
  });
});

describe('AskHumanTool telling the agent whether Dash will get the question', () => {
  it('says nothing is wrong when the bench daemon carries the mailbox', async () => {
    await scratch.state.installBenchService();

    await DeliveryReply.expectFor({
      tool: scratch.askTool(asking),
      undelivered: undefined,
    });
  });
});
