import { type ActionFailure, fail, redirect } from '@sveltejs/kit';
import { z, type ZodType } from 'zod';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import type {
  TaskFormName,
  TaskFormReply,
} from '#lib/tasks/task-action-result.ts';
import {
  taskIdFormSchema,
  taskQuestionFormSchema,
} from '#lib/tasks/task-forms.ts';
import type { TaskActionEvent } from '#lib/server/tasks/task-action-event.ts';
import {
  type TaskActionsProps,
  taskActionsPropsSchema,
} from '#lib/server/tasks/task-action-props.ts';
import { TaskRefusals } from '#lib/server/tasks/task-refusals.ts';

type Reply = TaskFormReply | ActionFailure<TaskFormReply>;

const unreadableQuestion =
  'Write the question in 1 to 4,000 characters, then send it.';

/**
 * The task pages' form actions: `?/ask` on Tasks starts a research thread and opens it, and
 * `?/followUp`, `?/markAnswered`, `?/cancel`, `?/interrupt` (halts a chat's turn, leaving it open) and `?/retry` on a thread change it. Each calls
 * Mission Control from the web server and answers with a message when it was refused.
 */
export interface TaskActions {
  readonly ask: (event: TaskActionEvent) => Promise<Reply>;
  readonly followUp: (event: TaskActionEvent) => Promise<Reply>;
  readonly markAnswered: (event: TaskActionEvent) => Promise<Reply>;
  readonly cancel: (event: TaskActionEvent) => Promise<Reply>;
  readonly interrupt: (event: TaskActionEvent) => Promise<Reply>;
  readonly retry: (event: TaskActionEvent) => Promise<Reply>;
}

export class MissionControlTaskActions implements TaskActions {
  private readonly apiBaseUrl: string;

  constructor(props: TaskActionsProps) {
    this.apiBaseUrl = taskActionsPropsSchema.parse(props).apiBaseUrl;
  }

  readonly ask = async (event: TaskActionEvent): Promise<Reply> => {
    const posted = Object.fromEntries(await event.request.formData());
    const form = taskQuestionFormSchema.safeParse(posted);
    if (!form.success) return this.unreadableQuestion({ form: 'ask', posted });

    let threadId: string;
    try {
      threadId = (await this.client(event).ask(form.data)).thread.id;
    } catch (error) {
      return this.refusal({
        form: 'ask',
        error,
        didNot: 'take that question',
        question: form.data.question,
      });
    }
    redirect(303, `/tasks/${threadId}`);
  };

  readonly followUp = async (event: TaskActionEvent): Promise<Reply> => {
    const threadId = event.params['id'];
    const posted = Object.fromEntries(await event.request.formData());
    const form = taskQuestionFormSchema.safeParse(posted);
    if (threadId === undefined || !form.success) {
      return this.unreadableQuestion({ form: 'followUp', posted });
    }

    try {
      const { question, benchId } = form.data;
      await this.client(event).followUp({ threadId, question, benchId });
      return this.done({ form: 'followUp', taskId: null });
    } catch (error) {
      return this.refusal({
        form: 'followUp',
        error,
        didNot: 'take that follow-up',
        question: form.data.question,
      });
    }
  };

  readonly markAnswered = async (event: TaskActionEvent): Promise<Reply> => {
    const threadId = event.params['id'];
    if (threadId === undefined) {
      return this.unreadable({ form: 'markAnswered', taskId: null });
    }

    try {
      await this.client(event).markAnswered({ threadId });
      return this.done({ form: 'markAnswered', taskId: null });
    } catch (error) {
      return this.refusal({
        form: 'markAnswered',
        error,
        didNot: 'mark that answered',
      });
    }
  };

  readonly cancel = async (event: TaskActionEvent): Promise<Reply> => {
    const taskId = await this.taskIdOf(event);
    if (taskId === null) return this.unreadable({ form: 'cancel', taskId });

    try {
      await this.client(event).cancel({ taskId });
      return this.done({ form: 'cancel', taskId });
    } catch (error) {
      return this.refusal({
        form: 'cancel',
        error,
        didNot: 'cancel that task',
        taskId,
      });
    }
  };

  readonly interrupt = async (event: TaskActionEvent): Promise<Reply> => {
    const taskId = await this.taskIdOf(event);
    if (taskId === null) return this.unreadable({ form: 'interrupt', taskId });

    try {
      await this.client(event).interrupt({ taskId });
      return this.done({ form: 'interrupt', taskId });
    } catch (error) {
      return this.refusal({
        form: 'interrupt',
        error,
        didNot: 'interrupt that chat',
        taskId,
      });
    }
  };

  readonly retry = async (event: TaskActionEvent): Promise<Reply> => {
    const taskId = await this.taskIdOf(event);
    if (taskId === null) return this.unreadable({ form: 'retry', taskId });

    try {
      await this.client(event).retry({ taskId });
      return this.done({ form: 'retry', taskId });
    } catch (error) {
      return this.refusal({
        form: 'retry',
        error,
        didNot: 'retry that task',
        taskId,
      });
    }
  };

  private client(event: TaskActionEvent): HttpTasks {
    return new HttpTasks({ baseUrl: this.apiBaseUrl, fetch: event.fetch });
  }

  private async taskIdOf(event: TaskActionEvent): Promise<string | null> {
    const posted = Object.fromEntries(await event.request.formData());
    return this.parse(taskIdFormSchema, posted)?.taskId ?? null;
  }

  private parse<T>(
    schema: ZodType<T>,
    posted: Record<string, FormDataEntryValue>,
  ): T | null {
    const parsed = schema.safeParse(posted);
    return parsed.success ? parsed.data : null;
  }

  private done(props: { form: TaskFormName; taskId: string | null }): Reply {
    return { taskForm: { ...props, question: null, message: null } };
  }

  private unreadableQuestion(props: {
    form: TaskFormName;
    posted: Record<string, FormDataEntryValue>;
  }): Reply {
    const question = z.string().safeParse(props.posted['question']);
    return fail(400, {
      taskForm: {
        form: props.form,
        taskId: null,
        question: question.success ? question.data : null,
        message: unreadableQuestion,
      },
    });
  }

  private unreadable(props: {
    form: TaskFormName;
    taskId: string | null;
  }): Reply {
    return fail(400, {
      taskForm: {
        ...props,
        question: null,
        message: 'That isn’t a change Dash can make to a task.',
      },
    });
  }

  private refusal(props: {
    form: TaskFormName;
    error: unknown;
    didNot: string;
    taskId?: string;
    question?: string;
  }): Reply {
    const { status, message } = TaskRefusals.of(props);
    return fail(status, {
      taskForm: {
        form: props.form,
        taskId: props.taskId ?? null,
        question: props.question ?? null,
        message,
      },
    });
  }
}
