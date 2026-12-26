import { z } from 'zod';

import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { TranscriptLines } from '#src/tasks/__tests__/support/chat/transcript-lines.ts';
import {
  type TasksHarness,
  type TasksHttpAnswer,
} from '#src/tasks/__tests__/support/tasks-harness.ts';
import type { chatMessageEditBodySchema } from '#src/tasks/contracts/task-chat-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const chatEditHarnessPropsSchema = z.object({
  harness: z.custom<TasksHarness>(),
  benchId: z.string().min(1),
  authorization: z.string().min(1),
  taskId: z.uuid(),
  claimId: z.uuid(),
});

const servedSchema = z.object({
  messages: z.array(z.object({ id: z.string(), text: z.string() })),
});

/** One chat the bench holds, called by its owner and by the bench's daemon as each calls it. */
export class ChatEditHarness {
  readonly benchId: string;
  readonly taskId: string;
  readonly claimId: string;
  private readonly harness: TasksHarness;
  private readonly authorization: string;

  constructor(props: z.input<typeof chatEditHarnessPropsSchema>) {
    const parsed = chatEditHarnessPropsSchema.parse(props);
    this.harness = parsed.harness;
    this.benchId = parsed.benchId;
    this.authorization = parsed.authorization;
    this.taskId = parsed.taskId;
    this.claimId = parsed.claimId;
  }

  async say(text: string): Promise<TasksHttpAnswer> {
    return this.harness.request({
      method: 'POST',
      url: `/api/tasks/${this.taskId}/messages`,
      payload: { text },
    });
  }

  /** Edits the line numbered `seq` to say "New", unless `body` says otherwise. */
  async edit(props: {
    seq: number | string;
    body?: z.input<typeof chatMessageEditBodySchema>;
    cookie?: string;
  }): Promise<TasksHttpAnswer> {
    return this.harness.request({
      method: 'PATCH',
      url: `/api/tasks/${this.taskId}/messages/${props.seq}`,
      payload: props.body ?? { text: 'New' },
      cookie: props.cookie,
    });
  }

  async transcript(): Promise<TasksHttpAnswer> {
    return this.harness.request({
      method: 'GET',
      url: `/api/tasks/${this.taskId}/transcript`,
    });
  }

  /** The messages the bench is served on a read. */
  async fetch(
    take: 'urgent' | 'all',
  ): Promise<z.infer<typeof servedSchema>['messages']> {
    const response = await this.harness.app.inject({
      method: 'GET',
      url: `${this.benchPath()}/messages?claimId=${this.claimId}&take=${take}`,
      headers: { authorization: this.authorization },
    });
    return servedSchema.parse(response.json()).messages;
  }

  /** The bench acknowledges the messages, and answers the status. */
  async acknowledge(messageIds: string[]): Promise<number> {
    const response = await this.harness.app.inject({
      method: 'POST',
      url: `${this.benchPath()}/messages/ack`,
      headers: { authorization: this.authorization },
      payload: { claimId: this.claimId, messageIds },
    });
    return response.statusCode;
  }

  /** The bench stores one line the agent finished. */
  async storeReply(): Promise<void> {
    await this.harness.app.inject({
      method: 'POST',
      url: `${this.benchPath()}/transcript`,
      headers: { authorization: this.authorization },
      payload: { claimId: this.claimId, entries: [TranscriptLines.agent(1)] },
    });
  }

  private benchPath(): string {
    return `/api/benches/${this.benchId}/tasks/${this.taskId}`;
  }

  /** Pairs a bench with a key, and has it take a new chat of the owner's. */
  static async over(harness: TasksHarness): Promise<ChatEditHarness> {
    const benchId = await harness.pairBench({ benchId: 'desk' });
    const { auth } = harness.accounts;
    const key = await auth.serviceAccounts.issueKey({
      context: await auth.identity.auth.$context,
      workspaceId: foundingWorkspaceId,
      input: { serviceAccountId: benchId },
    });
    return new ChatEditHarness({
      harness,
      benchId,
      authorization: `Bearer ${key.secret}`,
      ...(await ChatScenarios.held(harness, benchId)),
    });
  }
}
