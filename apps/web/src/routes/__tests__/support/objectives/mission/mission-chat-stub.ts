import { z } from 'zod';
import { chatTaskId, chatThreadId } from '#support/tasks/stub-task-chat.ts';

/** The thread and task of the mission chat the stub serves over the passkeys epic. */
export const missionChatThreadId = 'd0000000-0000-4000-8000-000000000001';
export const missionChatTaskId = 'd0000000-0000-4000-8000-000000000002';

const epicId = 'E_passkeys';

const scenarioSchema = z.enum([
  'none',
  'queued',
  'running',
  'paused',
  'stopping',
  'ended',
  'failed',
]);

const controlPath = new RegExp(
  `^/api/tasks/(?:${missionChatTaskId}|${chatTaskId})/(?<control>pause|resume|stop)$`,
  'u',
);

/** The paths `ObjectivesStub` serves: the objective routes, and the mission chat's controls. */
export const objectivePaths =
  /^\/(?:objectives(?!\/[^/]+\/tasks$)|api\/tasks\/[^/]+\/(?:pause|resume|stop)$)/u;

/**
 * The `missionChat` of one objective and the task controls over it.
 * `POST /objectives/__stub/mission-chat?state=` picks `none`, `queued`, `running`, `paused`,
 * `stopping`, `ended` or `failed`, on the passkeys epic unless `&on=` names another objective; with `&chat=stub` the block
 * points at `StubTaskChat`'s thread and task, so the chat can be read, and with `&network=local` the
 * chat may use the local network; without it the block says nothing of the network. `GET
 * /objectives/__stub/mission-controls` lists the controls received.
 */
export class MissionChatStub {
  private scenario: z.infer<typeof scenarioSchema> = 'none';
  private received: string[] = [];
  private objectiveId = epicId;
  private stubChat = false;
  private localNetwork = false;

  reset(): void {
    this.scenario = 'none';
    this.received = [];
    this.objectiveId = epicId;
    this.stubChat = false;
    this.localNetwork = false;
  }

  /** The stub's answer to a mission chat hook or a signed-in person's control, else `null`. */
  answer(props: {
    url: URL;
    signedIn: boolean;
  }): { status: number; body: object } | null {
    const { pathname, searchParams } = props.url;
    if (pathname === '/objectives/__stub/mission-chat') {
      this.scenario = scenarioSchema.parse(searchParams.get('state'));
      this.received = [];
      this.objectiveId = searchParams.get('on') ?? epicId;
      this.stubChat = searchParams.get('chat') === 'stub';
      this.localNetwork = searchParams.get('network') === 'local';
      return { status: 200, body: { scenario: this.scenario } };
    }
    if (pathname === '/objectives/__stub/mission-controls') {
      return { status: 200, body: { received: this.received } };
    }
    const control = controlPath.exec(pathname)?.groups?.['control'];
    if (control === undefined || !props.signedIn) return null;

    this.received.push(pathname);
    if (control === 'stop') this.scenario = 'stopping';
    else this.scenario = control === 'pause' ? 'paused' : 'running';
    return { status: 202, body: {} };
  }

  /** The chat the mission read of `objectiveId` carries. */
  chatOn(objectiveId: string): object | null {
    if (this.scenario === 'none' || objectiveId !== this.objectiveId) {
      return null;
    }
    const at = new Date().toISOString();
    const chat = {
      threadId: this.stubChat ? chatThreadId : missionChatThreadId,
      taskId: this.stubChat ? chatTaskId : missionChatTaskId,
      state: this.taskState(),
      agentId: 'd0000000-0000-4000-8000-000000000003',
      agentName: 'Atlas',
      agentHue: 'violet',
      benchId: 'd0000000-0000-4000-8000-000000000004',
      benchName: 'Studio Mac',
      claudeTokenId: 'd0000000-0000-4000-8000-000000000005',
      claudeTokenLabel: 'Personal',
      spendUsd: 1.25,
      trustedLogins: ['octocat', 'hubot'],
      baseBranch: 'main',
      ticketsInFlight: 2,
      pausedAt: this.scenario === 'paused' ? at : null,
      pauseRequestedAt: null,
      stopRequestedAt: this.scenario === 'stopping' ? at : null,
    };
    return this.localNetwork ? { ...chat, network: 'local' } : chat;
  }

  private taskState(): 'queued' | 'running' | 'cancelled' | 'failed' {
    if (this.scenario === 'queued') return 'queued';
    if (this.scenario === 'failed') return 'failed';
    return this.scenario === 'ended' ? 'cancelled' : 'running';
  }
}
