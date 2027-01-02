import {
  type ActionFailure,
  fail,
  redirect,
  type RequestEvent,
} from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectiveMissionStarts } from '#lib/api/objective-missions/http-objective-mission-starts.ts';
import {
  preparationRepositorySchema,
  preparationStartRequestSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import {
  chosenIdSchema,
  networkChoiceSchema,
} from '#lib/server/objectives/mission-start/mission-form-fields.ts';
import { TaskRefusals } from '#lib/server/tasks/task-refusals.ts';

export const missionPrepareActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type MissionPrepareActionProps = z.input<
  typeof missionPrepareActionPropsSchema
>;

export type MissionPrepareActionEvent = Pick<
  RequestEvent,
  'fetch' | 'params' | 'request'
>;

/** Why no preparation chat opened. One that opens redirects to it instead. */
export interface MissionPrepareResult {
  missionPreparation: { message: string };
}

type Reply = ActionFailure<MissionPrepareResult>;

/** Where the sheet words a refusal differently from the Tasks pages. */
const sheetRefusals = new Map<string, string>([
  ['TASK_BENCH_CANNOT_CHAT', 'That bench can’t run chats yet.'],
]);

const preparationFormSchema = preparationStartRequestSchema.extend({
  benchId: chosenIdSchema,
  network: networkChoiceSchema,
  repository: z.preprocess(
    (value) => value || undefined,
    preparationRepositorySchema.optional(),
  ),
});

/** The Objective page's `?/prepareMission` form action: opens the objective's preparation chat. */
export interface MissionPrepareAction {
  readonly prepareMission: (event: MissionPrepareActionEvent) => Promise<Reply>;
}

export class MissionControlMissionPrepareAction implements MissionPrepareAction {
  private readonly apiBaseUrl: string;

  constructor(props: MissionPrepareActionProps) {
    this.apiBaseUrl = missionPrepareActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly prepareMission = async (
    event: MissionPrepareActionEvent,
  ): Promise<Reply> => {
    const id = event.params['id'];
    const form = await event.request.formData();
    const parsed = preparationFormSchema.safeParse({
      agentId: form.get('agentId') ?? '',
      benchId: form.get('benchId') ?? '',
      network: form.get('network'),
      repository: form.get('repository'),
    });
    if (id === undefined || !parsed.success) {
      return fail(400, {
        missionPreparation: { message: 'Check the agent and try again.' },
      });
    }

    let threadId: string;
    try {
      const starts = new HttpObjectiveMissionStarts({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      });
      ({ threadId } = await starts.prepare({ id, request: parsed.data }));
    } catch (error) {
      return this.refusal({ error });
    }
    redirect(303, `/tasks/${encodeURIComponent(threadId)}`);
  };

  private refusal(props: { error: unknown }): Reply {
    const { error } = props;
    const worded =
      error instanceof MissionControlError
        ? sheetRefusals.get(error.code)
        : undefined;
    const { status, message } =
      error instanceof MissionControlError && worded !== undefined
        ? { status: error.status, message: worded }
        : TaskRefusals.of({ error, didNot: 'start that chat' });
    return fail(status, { missionPreparation: { message } });
  }
}
