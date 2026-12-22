import {
  type ActionFailure,
  fail,
  redirect,
  type RequestEvent,
} from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import { TaskRefusals } from '#lib/server/tasks/task-refusals.ts';
import type { TaskFormReply } from '#lib/tasks/task-action-result.ts';
import { taskQuestionFormSchema } from '#lib/tasks/task-forms.ts';

export const objectiveResearchActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ObjectiveResearchActionProps = z.input<
  typeof objectiveResearchActionPropsSchema
>;

export type ObjectiveResearchActionEvent = Pick<
  RequestEvent,
  'fetch' | 'params' | 'request'
>;

type Reply = ActionFailure<TaskFormReply>;

const unreadableQuestion =
  'Write the question in 1 to 4,000 characters, then send it.';

/** The Objective page's `?/research` form action: starts a research thread linked to the page's objective and opens it. A refusal comes back as the page's `taskForm` message, with the question as typed. */
export interface ObjectiveResearchAction {
  readonly research: (event: ObjectiveResearchActionEvent) => Promise<Reply>;
}

export class MissionControlObjectiveResearchAction implements ObjectiveResearchAction {
  private readonly apiBaseUrl: string;

  constructor(props: ObjectiveResearchActionProps) {
    this.apiBaseUrl =
      objectiveResearchActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly research = async (
    event: ObjectiveResearchActionEvent,
  ): Promise<Reply> => {
    const posted = Object.fromEntries(await event.request.formData());
    const objectiveId = event.params['id'];
    const form = taskQuestionFormSchema.safeParse(posted);
    if (objectiveId === undefined || !form.success) {
      return this.refused({
        status: 400,
        message: unreadableQuestion,
        question: z.string().safeParse(posted['question']).data ?? null,
      });
    }

    let threadId: string;
    try {
      const created = await new HttpTasks({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).ask({ ...form.data, objectiveId });
      threadId = created.thread.id;
    } catch (error) {
      return this.refused({
        ...TaskRefusals.of({ error, didNot: 'take that question' }),
        question: form.data.question,
      });
    }
    redirect(303, `/tasks/${encodeURIComponent(threadId)}`);
  };

  private refused(props: {
    status: number;
    message: string;
    question: string | null;
  }): Reply {
    return fail(props.status, {
      taskForm: {
        form: 'ask',
        taskId: null,
        question: props.question,
        message: props.message,
      },
    });
  }
}
