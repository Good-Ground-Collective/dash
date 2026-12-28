import {
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  writeFile,
} from 'node:fs/promises';

import {
  addService,
  type SandboxServiceReply,
  sandboxServiceReply,
  sandboxServiceRequest,
} from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import type { ToolReply } from '#src/services/tool-server/tool-replies.js';

const session = 'session-a';
const otherRequestId = '4a1f9b2c-6d3e-4f8a-b7c5-1e2d3c4b5a69';
const redisCall = {
  service: 'redis',
  reason: 'A cache test.',
  sessionId: session,
};

let scratch: ToolServerScratch;

beforeEach(async () => {
  scratch = new ToolServerScratch({ taskId: 'task-1' });
  await scratch.state.installBenchService();
});

afterEach(async () => {
  await scratch.remove();
});

/** Plays the bench daemon on the session's `services/` folder. */
class Daemon {
  static readonly STARTED = {
    outcome: 'started' as const,
    host: 'redis',
    port: 6379,
  };

  static async requestNames(): Promise<string[]> {
    const names = await readdir(
      scratch.mailbox(session).servicesDirectory,
    ).catch(() => []);

    return names.filter((name) => name.endsWith('.request.json'));
  }

  /** The id of the request, once the tool has written it. */
  static async untilRequest(): Promise<string> {
    return RealWait.untilFound(async () => {
      const [name] = await Daemon.requestNames();
      return name?.replace('.request.json', '');
    }, 'a service request');
  }

  static async write(requestId: string, content: string): Promise<void> {
    const file = scratch.mailbox(session).serviceReplyFile(requestId);
    await writeFile(`${file}.tmp`, content);
    await rename(`${file}.tmp`, file);
  }

  static envelope(payload: Partial<SandboxServiceReply['payload']>): string {
    return JSON.stringify({
      schemaVersion: sandboxServiceReply.version,
      kind: sandboxServiceReply.kind,
      id: otherRequestId,
      emittedAt: '2026-12-27T10:00:00.000Z',
      payload,
    });
  }

  /** Calls the tool and answers its request with what `content` makes of the request's id. */
  static async answering(
    content: (requestId: string) => string,
  ): Promise<{ requestId: string; reply: ToolReply<unknown> }> {
    const call = scratch.addServiceTool().call(redisCall, undefined);
    const requestId = await Daemon.untilRequest();
    await Daemon.write(requestId, content(requestId));

    return { requestId, reply: await call };
  }

  static replying(payload: Partial<SandboxServiceReply['payload']>) {
    return Daemon.answering((requestId) =>
      Daemon.envelope({ requestId, ...payload }),
    );
  }
}

class Replies {
  static text(reply: ToolReply<unknown>): string {
    return reply.content[0].text;
  }

  static output(reply: ToolReply<unknown>) {
    if (!('structuredContent' in reply)) {
      throw new Error(`The reply is an error: ${Replies.text(reply)}`);
    }
    return addService.output.parse(reply.structuredContent);
  }
}

describe('AddServiceTool outside a task', () => {
  it.each([
    ['there is no task id', {}, true],
    ['no bench daemon is installed', { taskId: 'task-1' }, false],
  ])(
    'refuses with not-a-task and writes nothing when %s',
    async (_case, props, installed) => {
      await scratch.remove();
      scratch = new ToolServerScratch(props);
      if (installed) {
        await scratch.state.installBenchService();
      }

      const reply = await scratch.addServiceTool().call(redisCall, undefined);

      expect(Replies.output(reply)).toEqual({
        status: 'refused',
        reason: 'not-a-task',
      });
      await expect(
        stat(scratch.mailbox(session).sessionDirectory),
      ).rejects.toThrow('ENOENT');
    },
  );
});

describe('AddServiceTool refusing a call it cannot send', () => {
  it('lists the problems of an invalid input and writes nothing', async () => {
    const reply = await scratch
      .addServiceTool()
      .call({ service: 'redis', sessionId: session }, undefined);

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'add_service',
        problems: [
          'reason: Invalid input: expected string, received undefined',
        ],
      }),
    );
    expect(await Daemon.requestNames()).toEqual([]);
  });

  it('fails when there is no session to file the request under', async () => {
    const reply = await scratch
      .addServiceTool()
      .call({ service: 'redis', reason: 'A cache test.' }, undefined);

    expect(reply).toMatchObject({ isError: true });
    await expect(stat(scratch.state.config.mailboxRoot)).rejects.toThrow(
      'ENOENT',
    );
  });
});

describe('AddServiceTool writing the request', () => {
  it('writes an owner-only sandbox.service-request under services/ and nothing to the outbox', async () => {
    await scratch
      .addServiceTool({ waitLimitMs: 0 })
      .call({ ...redisCall, agentId: 'agent-1' }, undefined);

    const requestId = await Daemon.untilRequest();
    const mailbox = scratch.mailbox(session);
    const file = mailbox.serviceRequestFile(requestId);
    expect(
      sandboxServiceRequest.schema.parse(
        JSON.parse(await readFile(file, 'utf8')),
      ),
    ).toMatchObject({
      id: requestId,
      payload: { service: 'redis', reason: 'A cache test.' },
    });
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(mailbox.servicesDirectory)).mode & 0o777).toBe(0o700);
    expect(await readdir(mailbox.servicesDirectory)).toEqual([
      `${requestId}.request.json`,
    ]);
    expect(await scratch.outboxNames(session)).toEqual([]);
  });
});

describe('AddServiceTool reading the reply', () => {
  it('returns the host and port of a started service and deletes the reply', async () => {
    const { requestId, reply } = await Daemon.replying(Daemon.STARTED);

    expect(Replies.output(reply)).toEqual({
      status: 'started',
      host: 'redis',
      port: 6379,
    });
    expect(Replies.text(reply)).toContain('redis:6379');
    await expect(
      stat(scratch.mailbox(session).serviceReplyFile(requestId)),
    ).rejects.toThrow('ENOENT');
  });

  it.each([
    ['unknown-service', 'No such service.'],
    ['already-running', 'redis is already running at redis:6379.'],
    ['too-many', 'This task has too many added services.'],
  ])('returns a %s refusal with its issues', async (reason, message) => {
    const issues = [{ path: 'service', message }];

    const { reply } = await Daemon.replying({
      outcome: 'refused',
      reason,
      issues,
    });

    expect(Replies.output(reply)).toEqual({
      status: 'refused',
      reason,
      issues,
    });
    expect(Replies.text(reply)).toContain(reason);
    expect(Replies.text(reply)).toContain(message);
  });

  it('keeps waiting past the reply to another request', async () => {
    const call = scratch.addServiceTool().call(redisCall, undefined);
    const requestId = await Daemon.untilRequest();

    await Daemon.write(
      otherRequestId,
      Daemon.envelope({
        requestId: otherRequestId,
        outcome: 'refused',
        reason: 'start-failed',
      }),
    );
    await Daemon.write(
      requestId,
      Daemon.envelope({ requestId, ...Daemon.STARTED }),
    );

    expect(Replies.output(await call)).toMatchObject({ status: 'started' });
    await expect(
      stat(scratch.mailbox(session).serviceReplyFile(otherRequestId)),
    ).resolves.toBeDefined();
  });
});

describe('AddServiceTool given a reply that breaks the contract', () => {
  it.each<[string, (requestId: string) => string]>([
    ['is not JSON', () => 'not json'],
    ['is not a service reply', () => JSON.stringify({ outcome: 'started' })],
    [
      'answers another request',
      () => Daemon.envelope({ requestId: otherRequestId, ...Daemon.STARTED }),
    ],
    [
      'has started with no host',
      (requestId) =>
        Daemon.envelope({ requestId, outcome: 'started', port: 6379 }),
    ],
    [
      'has started with no port',
      (requestId) =>
        Daemon.envelope({ requestId, outcome: 'started', host: 'redis' }),
    ],
    [
      'has started with a reason',
      (requestId) =>
        Daemon.envelope({
          requestId,
          ...Daemon.STARTED,
          reason: 'start-failed',
        }),
    ],
    [
      'has refused with no reason',
      (requestId) => Daemon.envelope({ requestId, outcome: 'refused' }),
    ],
    [
      'has refused with a host',
      (requestId) =>
        Daemon.envelope({
          requestId,
          outcome: 'refused',
          reason: 'start-failed',
          host: 'redis',
        }),
    ],
  ])(
    'reports queued, says the outcome is unknown and deletes the reply that %s',
    async (_case, content) => {
      const { requestId, reply } = await Daemon.answering(content);

      expect(Replies.output(reply)).toEqual({ status: 'queued' });
      expect(Replies.text(reply)).toContain('could not be read');
      expect(await scratch.state.log()).toContain(requestId);
      await expect(
        stat(scratch.mailbox(session).serviceReplyFile(requestId)),
      ).rejects.toThrow('ENOENT');
    },
  );
});

describe('AddServiceTool with no reply to report', () => {
  it('reports queued once the wait runs out', async () => {
    const reply = await scratch
      .addServiceTool({ waitLimitMs: 0 })
      .call(redisCall, undefined);

    expect(Replies.output(reply)).toEqual({ status: 'queued' });
    expect(Replies.text(reply)).toContain('may still start');
  });

  it('reports queued when the call is aborted', async () => {
    const abort = new AbortController();
    const call = scratch.addServiceTool().call(redisCall, abort.signal);
    await Daemon.untilRequest();

    abort.abort();

    expect(Replies.output(await call)).toEqual({ status: 'queued' });
  });

  it('reports queued and logs the cause when reading the reply fails', async () => {
    const call = scratch.addServiceTool().call(redisCall, undefined);
    const requestId = await Daemon.untilRequest();

    await mkdir(scratch.mailbox(session).serviceReplyFile(requestId));

    expect(Replies.output(await call)).toEqual({ status: 'queued' });
    expect(await scratch.state.log()).toContain('EISDIR');
  });
});
