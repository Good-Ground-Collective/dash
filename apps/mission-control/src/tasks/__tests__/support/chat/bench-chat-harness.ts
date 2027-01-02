import type { InjectOptions } from 'fastify';
import { z } from 'zod';

import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import type {
  BenchTasksHarness,
  BenchTasksResponse,
  PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { TaskImageFixtures } from '#src/tasks/__tests__/support/images/task-image-fixtures.ts';
import { TranscriptLines } from '#src/tasks/__tests__/support/chat/transcript-lines.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { ChatMessageSettings } from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const benchChatHarnessPropsSchema = z.object({
  harness: z.custom<BenchTasksHarness>(),
});

const answerBodySchema = z.union([z.record(z.string(), z.json()), z.null()]);

const requestBodySchema = z.record(z.string(), z.json());

type RequestBody = z.infer<typeof requestBodySchema>;

/** The chat routes of a bench, called as the bench's daemon calls them over the bench task harness. */
export class BenchChatHarness {
  private readonly harness: BenchTasksHarness;

  constructor(props: z.input<typeof benchChatHarnessPropsSchema>) {
    this.harness = benchChatHarnessPropsSchema.parse(props).harness;
  }

  /** Records that the bench's daemon reported just now and can run chats. */
  async reportChat(bench: PairedBench): Promise<void> {
    await this.harness.records.update({
      principalId: bench.principalId,
      reportedAt: new Date(),
      change: {
        info: {
          ...BenchFixtures.info().payload,
          tasks: { ready: true, chat: true, personal: true },
        },
      },
    });
  }

  /** The owner queues a chat to a bench that reports chat, and the bench claims it. */
  async claimed(props: {
    bench: PairedBench;
  }): Promise<{ task: Task; claimId: string }> {
    await this.reportChat(props.bench);
    const task = await TaskQueueing.queue(this.harness.world, {
      kind: 'chat',
      benchId: props.bench.principalId,
      ownerUserId: this.harness.ownerUserId,
      queuedAt: new Date(),
    });
    return this.harness.claimed({ bench: props.bench, task });
  }

  /** The owner says something in the chat. */
  async say(props: {
    taskId: string;
    text: string;
    sendNow?: boolean;
    settings?: ChatMessageSettings;
  }): Promise<void> {
    await this.harness.world.chatMessages.recordMessage({
      workspaceId: foundingWorkspaceId,
      authorUserId: this.harness.ownerUserId,
      taskId: props.taskId,
      text: props.text,
      imageIds: [],
      sendNow: props.sendNow ?? false,
      settings: props.settings,
      now: new Date(),
    });
  }

  /** The owner uploads `body` for the chat and answers the image's id. */
  async uploadedImage(props: {
    taskId: string;
    body: Buffer;
  }): Promise<string> {
    const sha256 = TaskImageFixtures.sha256(props.body);
    const result = await this.harness.images.owned.upload({
      userId: this.harness.ownerUserId,
      workspaceId: foundingWorkspaceId,
      taskId: props.taskId,
      sha256,
      body: props.body,
    });
    if (result.outcome === 'refused') {
      throw new TypeError(result.message);
    }
    return sha256;
  }

  /** The bench reads an image of the chat: the status, the content type and the bytes. */
  async image(props: ChatCall & { sha256: string }): Promise<BenchImageAnswer> {
    const benchId = props.benchId ?? props.bench.principalId;
    const response = await this.harness.app.inject({
      method: 'GET',
      url: `/api/benches/${benchId}/tasks/${props.taskId}/images/${props.sha256}?claimId=${props.claimId}`,
      headers: props.headers ?? { authorization: props.bench.authorization },
    });
    return {
      statusCode: response.statusCode,
      contentType: String(response.headers['content-type'] ?? ''),
      bytes: response.rawPayload,
    };
  }

  /** The bench reads the owner's pending messages and interrupt flag. */
  async messages(
    props: ChatCall & { take?: string },
  ): Promise<BenchTasksResponse> {
    const benchId = props.benchId ?? props.bench.principalId;
    const take = props.take === undefined ? '' : `&take=${props.take}`;
    return this.send({
      method: 'GET',
      url: `/api/benches/${benchId}/tasks/${props.taskId}/messages?claimId=${props.claimId}${take}`,
      props,
    });
  }

  /** The ids of the messages the bench is told of now, in order. */
  async pendingMessageIds(props: ChatCall): Promise<string[]> {
    const answer = await this.messages(props);
    return z
      .object({ messages: z.array(z.object({ id: z.string() })) })
      .parse(answer.body)
      .messages.map((message) => message.id);
  }

  /** The bench acknowledges the messages it handed to the agent. */
  async acknowledge(
    props: ChatCall & { messageIds: string[] },
  ): Promise<BenchTasksResponse> {
    return this.post(props, 'messages/ack', {
      claimId: props.claimId,
      messageIds: props.messageIds,
    });
  }

  /** The bench stores finished lines of the transcript. */
  async storeEntries(
    props: ChatCall & { entries: z.infer<typeof requestBodySchema>[] },
  ): Promise<BenchTasksResponse> {
    return this.post(props, 'transcript', {
      claimId: props.claimId,
      entries: props.entries,
    });
  }

  /** The bench streams text the agent is writing. */
  async delta(props: ChatCall & { text: string }): Promise<BenchTasksResponse> {
    return this.post(props, 'deltas', {
      claimId: props.claimId,
      text: props.text,
    });
  }

  /** The bench reports the chat's models, commands and current model. */
  async reportSessionOptions(
    props: ChatCall & { options: RequestBody },
  ): Promise<BenchTasksResponse> {
    const benchId = props.benchId ?? props.bench.principalId;
    return this.send({
      method: 'PUT',
      url: `/api/benches/${benchId}/tasks/${props.taskId}/session-options`,
      props,
      body: { claimId: props.claimId, ...props.options },
    });
  }

  /** The status each chat route answers when called as `props`, in the order messages, ack, transcript, deltas, session options. */
  async statusesOfEveryRoute(props: ChatCall): Promise<number[]> {
    return [
      (await this.messages(props)).statusCode,
      (
        await this.acknowledge({
          ...props,
          messageIds: [crypto.randomUUID()],
        })
      ).statusCode,
      (
        await this.storeEntries({
          ...props,
          entries: [TranscriptLines.agent(1)],
        })
      ).statusCode,
      (await this.delta({ ...props, text: 'Hello' })).statusCode,
      (
        await this.reportSessionOptions({
          ...props,
          options: { models: [], commands: [], currentModel: null },
        })
      ).statusCode,
    ];
  }

  private async post(
    props: ChatCall,
    action: string,
    body: RequestBody,
  ): Promise<BenchTasksResponse> {
    const benchId = props.benchId ?? props.bench.principalId;
    return this.send({
      method: 'POST',
      url: `/api/benches/${benchId}/tasks/${props.taskId}/${action}`,
      props,
      body,
    });
  }

  private async send(request: {
    method: 'GET' | 'POST' | 'PUT';
    url: string;
    props: ChatCall;
    body?: RequestBody;
  }): Promise<BenchTasksResponse> {
    const headers = {
      ...(request.props.headers ?? {
        authorization: request.props.bench.authorization,
      }),
    };
    const options: InjectOptions = {
      method: request.method,
      url: request.url,
      headers,
    };
    if (request.body !== undefined) {
      headers['content-type'] = 'application/json';
      options.payload = JSON.stringify(request.body);
    }
    const response = await this.harness.app.inject(options);
    return {
      statusCode: response.statusCode,
      body:
        response.body === '' ? null : answerBodySchema.parse(response.json()),
    };
  }
}

/** What the bench got back for an image. */
export interface BenchImageAnswer {
  statusCode: number;
  contentType: string;
  bytes: Buffer;
}

/** Who calls a chat route of which task, and under which claim. */
interface ChatCall {
  bench: PairedBench;
  taskId: string;
  claimId: string;
  benchId?: string;
  headers?: Record<string, string>;
}
