import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { RelayHaltRecord } from '#src/services/relay-halt-record/relay-halt-record.js';
import {
  AskHumanReply,
  type UndeliveredReason,
} from '#src/services/tool-server/ask-human-reply.js';
import { AskHumanTool } from '#src/services/tool-server/ask-human-tool.js';

const call = {
  context: 'Choosing the settings layout.',
  blocking: true,
  questions: ToolServerScratch.QUESTIONS,
};

const relaySettings = {
  DASH_API_URL: 'http://127.0.0.1:9',
  DASH_API_KEY: 'dash_test-key',
  DASH_REPORTER_NAME: 'test-reporter',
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
    expect(await scratch.outboxFiles('startup-session')).toEqual([]);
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
    expect(await scratch.outboxFiles('startup-session')).toEqual([]);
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

  it('says nothing is wrong when the bench daemon carries the mailbox, whatever the relay configuration', async () => {
    await scratch.state.installBenchService();

    await DeliveryReply.expectFor({
      tool: scratch.askTool({
        ...asking,
        environment: { ...relaySettings, DASH_API_KEY: 'not-a-dash-key' },
      }),
      undelivered: undefined,
    });
  });
});

describe('AskHumanTool when Dash refused the key', () => {
  it('says the key was refused when the relay is halted', async () => {
    await RelayHaltRecord.record({
      haltPath: scratch.state.config.relayHaltPath,
      fingerprint: new RelayConfig({
        apiUrl: relaySettings.DASH_API_URL,
        apiKey: relaySettings.DASH_API_KEY,
        reporterName: relaySettings.DASH_REPORTER_NAME,
      }).fingerprint,
      status: 401,
      now: new Date(),
    });

    await DeliveryReply.expectFor({
      tool: scratch.askTool({ ...asking, environment: relaySettings }),
      undelivered: 'halted',
    });
  });
});

describe('AskHumanTool when the relay configuration is invalid', () => {
  it('still returns the question ID, and logs why', async () => {
    await DeliveryReply.expectFor({
      tool: scratch.askTool({
        ...asking,
        environment: { ...relaySettings, DASH_API_KEY: 'not-a-dash-key' },
      }),
      undelivered: 'invalid-configuration',
    });

    expect(await scratch.state.log()).toMatch(
      /mcp-relay pid=\d+ RelayConfigInvalidError/,
    );
  });
});

describe('AskHumanTool when starting the relay fails', () => {
  it('says the relay could not be started when the state folder is unusable', async () => {
    const blocker = path.join(scratch.state.directory, 'blocker');
    await writeFile(blocker, 'a file where the state folder should be');
    const tool = new AskHumanTool({
      config: new ToolServerConfig({
        hooks: new HooksConfig({
          stateDirectory: path.join(blocker, 'state'),
          mailboxRoot: scratch.state.config.mailboxRoot,
        }),
        startupSessionId: 'startup-session',
        environment: {
          XDG_CONFIG_HOME: scratch.state.directory,
          ...relaySettings,
        },
      }),
      log: scratch.log,
    });

    await DeliveryReply.expectFor({ tool, undelivered: 'relay-not-started' });
  });
});
