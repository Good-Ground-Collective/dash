import { readdir, stat } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';

const session = VerdictFiles.SESSION;

const call = { title: 'Layout', kind: 'html', widths: ['compact'] };

let scratch: ToolServerScratch;

class Hooked {
  static async call(extra: { artifactId?: string } = {}) {
    await scratch.page('a.html');

    return {
      ...call,
      path: 'a.html',
      sessionId: session,
      cwd: scratch.state.directory,
      ...extra,
    };
  }
}

beforeEach(() => {
  scratch = new ToolServerScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('publish_artifact over stdio when Dash decides', () => {
  beforeEach(async () => {
    await scratch.state.installBenchService();
  });

  it('resolves a relative path against the folder the hook gave, and returns the accepted artifact with its page', async () => {
    const server = scratch.startServer();
    await server.initialize();

    const replying = server.callTool('publish_artifact', await Hooked.call());
    const artifact = await scratch.untilArtifact(session);
    const { artifactId } = artifact.payload;
    const file = await VerdictFiles.writeStatus({
      mailbox: scratch.mailbox(session),
      artifactId,
      content: VerdictFiles.status({ artifactId }),
    });
    const reply = await RealWait.within(replying, 'the tool result');

    expect(reply.structuredContent).toEqual({
      artifactId,
      version: 1,
      status: 'accepted',
      url: VerdictFiles.URL,
    });
    expect(reply.isError).toBeUndefined();
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('publish_artifact over stdio when Dash refuses', () => {
  beforeEach(async () => {
    await scratch.state.installBenchService();
  });

  it('returns the reasons when Dash rejects it', async () => {
    const server = scratch.startServer();
    await server.initialize();

    const replying = server.callTool('publish_artifact', await Hooked.call());
    const { payload } = await scratch.untilArtifact(session);
    const problems = [
      {
        code: 'overflow' as const,
        message: 'Too wide.',
        width: 'compact' as const,
      },
    ];
    await VerdictFiles.writeStatus({
      mailbox: scratch.mailbox(session),
      artifactId: payload.artifactId,
      content: VerdictFiles.status({
        artifactId: payload.artifactId,
        state: 'rejected',
        url: undefined,
        problems,
      }),
    });

    expect(
      (await RealWait.within(replying, 'the tool result')).structuredContent,
    ).toEqual({
      artifactId: payload.artifactId,
      version: 1,
      status: 'rejected',
      problems,
    });
  });

  it('returns it as rejected, with no problem codes, when the forwarder recorded a refusal as invalid', async () => {
    const server = scratch.startServer();
    await server.initialize();

    const replying = server.callTool('publish_artifact', await Hooked.call());
    const { payload } = await scratch.untilArtifact(session);
    await VerdictFiles.writeRefusal({
      mailbox: scratch.mailbox(session),
      artifactId: payload.artifactId,
      content: VerdictFiles.refusal({ artifactId: payload.artifactId }),
    });

    expect(
      (await RealWait.within(replying, 'the tool result')).structuredContent,
    ).toEqual({
      artifactId: payload.artifactId,
      version: 1,
      status: 'rejected',
    });
  });
});

describe('publish_artifact over stdio while it waits', () => {
  beforeEach(async () => {
    await scratch.state.installBenchService();
  });

  it('answers get_answer and ask_human on the same server before the verdict comes', async () => {
    const server = scratch.startServer();
    await server.initialize();
    const waiting = server.callTool('publish_artifact', await Hooked.call());
    const artifact = await scratch.untilArtifact(session);

    const answer = await server.callTool('get_answer', {
      questionId: VerdictFiles.ARTIFACT,
    });
    const question = await server.callTool('ask_human', {
      context: 'Choosing the layout.',
      blocking: false,
      questions: ToolServerScratch.QUESTIONS,
      sessionId: session,
    });
    await VerdictFiles.writeStatus({
      mailbox: scratch.mailbox(session),
      artifactId: artifact.payload.artifactId,
      content: VerdictFiles.status({ artifactId: artifact.payload.artifactId }),
    });

    expect(answer.structuredContent).toEqual({ status: 'open' });
    expect(Object.keys(question.structuredContent ?? {})).toEqual([
      'questionId',
    ]);
    expect(
      (await RealWait.within(waiting, 'the tool result')).structuredContent,
    ).toEqual({
      artifactId: artifact.payload.artifactId,
      version: 1,
      status: 'accepted',
      url: VerdictFiles.URL,
    });
  });

  it('exits when its input closes, instead of waiting out the limit', async () => {
    const server = scratch.startServer();
    await server.initialize();
    void server.callTool('publish_artifact', await Hooked.call());
    await scratch.untilArtifact(session);

    expect(await RealWait.within(server.stop(), 'the server to exit')).toBe(0);
  });

  it('exits at once on SIGTERM, with the code a shell reports for it', async () => {
    const server = scratch.startServer();
    await server.initialize();
    void server.callTool('publish_artifact', await Hooked.call());
    await scratch.untilArtifact(session);

    expect(
      await RealWait.within(server.endWith('SIGTERM'), 'the server to exit'),
    ).toBe(143);
  });
});

describe('publish_artifact over stdio when there is nothing to wait for', () => {
  it('lists the problems of a missing file and writes nothing', async () => {
    const server = scratch.startServer();
    await server.initialize();
    const missing = `${scratch.state.directory}/missing.html`;

    const reply = await server.callTool('publish_artifact', {
      ...call,
      path: missing,
      sessionId: session,
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'publish_artifact',
        problems: [`path: ${missing}: it is not a file`],
      }),
    );
    await expect(
      readdir(scratch.mailbox(session).sessionDirectory),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('says at once that nothing here will deliver it, with the artifactId and version, when there is no sender', async () => {
    const server = scratch.startServer();
    await server.initialize();

    const reply = await server.callTool(
      'publish_artifact',
      await Hooked.call(),
    );

    const artifact = await scratch.untilArtifact(session);
    expect(reply.structuredContent).toEqual({
      artifactId: artifact.payload.artifactId,
      version: 1,
      status: 'queued',
    });
    expect(reply.content[0]?.text).toMatch(
      /^Artifact \S+ version 1 is saved on this machine, but nothing here will deliver it to Dash: /,
    );
  });
});

describe('publish_artifact over stdio publishing more than one file', () => {
  it('publishes four variants with their descriptions, for the owner, as the agent that called', async () => {
    const server = scratch.startServer();
    await server.initialize();
    const variants = await Promise.all(
      ['A', 'B', 'C', 'D'].map(async (key) => ({
        key,
        label: `Option ${key}`,
        description: `How ${key} differs`,
        path: await scratch.page(`${key}.html`),
      })),
    );

    await server.callTool('publish_artifact', {
      ...call,
      audience: 'owner',
      sessionId: session,
      agentId: 'agent-1',
      variants,
    });

    const { payload } = await scratch.untilArtifact(session);
    expect({
      agentId: payload.agentId,
      audience: payload.audience,
      variants: payload.variants.map(({ key, label, description }) => ({
        key,
        label,
        description,
      })),
    }).toEqual({
      agentId: 'agent-1',
      audience: 'owner',
      variants: ['A', 'B', 'C', 'D'].map((key) => ({
        key,
        label: `Option ${key}`,
        description: `How ${key} differs`,
      })),
    });
  });
});

describe('publish_artifact over stdio revising an artifact', () => {
  it('publishes the next version of an artifact from the same session', async () => {
    const server = scratch.startServer();
    await server.initialize();
    const first = await server.callTool(
      'publish_artifact',
      await Hooked.call(),
    );

    const { artifactId } = (await scratch.untilArtifact(session)).payload;

    const second = await server.callTool(
      'publish_artifact',
      await Hooked.call({ artifactId }),
    );

    expect(
      [first, second].map(({ structuredContent }) => structuredContent),
    ).toEqual([
      { artifactId, version: 1, status: 'queued' },
      { artifactId, version: 2, status: 'queued' },
    ]);
  });
});
