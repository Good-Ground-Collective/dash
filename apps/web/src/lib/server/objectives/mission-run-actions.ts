import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import {
  HttpMissionRunControls,
  type MissionRunControlsClient,
} from '#lib/api/tasks/http-mission-run-controls.ts';
import {
  MissionControlMissionStopAction,
  type MissionStopAction,
  type MissionStopResult,
} from '#lib/server/objectives/mission-stop-action.ts';
import { TaskRefusals } from '#lib/server/tasks/task-refusals.ts';

export const missionRunActionsPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type MissionRunActionsProps = z.input<
  typeof missionRunActionsPropsSchema
>;

export type MissionRunActionEvent = Pick<
  RequestEvent,
  'fetch' | 'params' | 'request'
>;

/** What the mission chat's row shows after a control: a `message` when it wasn't taken. */
export interface MissionControlResult {
  missionControl: { message: string | null };
}

type Reply = MissionControlResult | ActionFailure<MissionControlResult>;

type StopReply = Reply | MissionStopResult | ActionFailure<MissionStopResult>;

const postedSchema = z.object({ taskId: z.string().min(1).optional() });

const taskFormSchema = z.object({ taskId: z.string().min(1) });

/**
 * The Objective page's `?/pauseMission`, `?/resumeMission` and `?/stopMission` form actions. A
 * posted `taskId` names the mission chat's task; a stop without one is asked of the mission that
 * reports over the objective.
 */
export interface MissionRunActions {
  readonly pauseMission: (event: MissionRunActionEvent) => Promise<Reply>;
  readonly resumeMission: (event: MissionRunActionEvent) => Promise<Reply>;
  readonly stopMission: (event: MissionRunActionEvent) => Promise<StopReply>;
}

export class MissionControlMissionRunActions implements MissionRunActions {
  private readonly apiBaseUrl: string;
  private readonly reportedStop: MissionStopAction;

  constructor(props: MissionRunActionsProps) {
    this.apiBaseUrl = missionRunActionsPropsSchema.parse(props).apiBaseUrl;
    this.reportedStop = new MissionControlMissionStopAction({
      apiBaseUrl: this.apiBaseUrl,
    });
  }

  readonly pauseMission = (event: MissionRunActionEvent): Promise<Reply> =>
    this.fromForm({ event, control: 'pause' });

  readonly resumeMission = (event: MissionRunActionEvent): Promise<Reply> =>
    this.fromForm({ event, control: 'resume' });

  readonly stopMission = async (
    event: MissionRunActionEvent,
  ): Promise<StopReply> => {
    const form = postedSchema.safeParse(
      Object.fromEntries(await event.request.formData()),
    );
    if (!form.success) return this.refusedForm();

    const { taskId } = form.data;
    return taskId === undefined
      ? this.reportedStop.stopMission(event)
      : this.ask({ event, control: 'stop', taskId });
  };

  private async fromForm(props: {
    event: MissionRunActionEvent;
    control: keyof MissionRunControlsClient;
  }): Promise<Reply> {
    const form = taskFormSchema.safeParse(
      Object.fromEntries(await props.event.request.formData()),
    );
    if (!form.success) return this.refusedForm();
    return this.ask({ ...props, taskId: form.data.taskId });
  }

  private refusedForm(): ActionFailure<MissionControlResult> {
    return fail(400, {
      missionControl: { message: 'That isn’t a mission Dash can change.' },
    });
  }

  private async ask(props: {
    event: MissionRunActionEvent;
    control: keyof MissionRunControlsClient;
    taskId: string;
  }): Promise<Reply> {
    const { event, control, taskId } = props;
    const client: MissionRunControlsClient = new HttpMissionRunControls({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      await client[control]({ taskId });
      return { missionControl: { message: null } };
    } catch (error) {
      const { status, message } = TaskRefusals.of({
        error,
        didNot: `${control} the mission`,
      });
      return fail(status, { missionControl: { message } });
    }
  }
}
