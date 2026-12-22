export type TaskFormName =
  'ask' | 'followUp' | 'markAnswered' | 'cancel' | 'interrupt' | 'retry';

/** What a task form's page shows after the form was sent: which form, which task it was for, and why it was refused. `message` is `null` once the change went through, and `question` hands back what was typed. */
export interface TaskFormOutcome {
  form: TaskFormName;
  taskId: string | null;
  question: string | null;
  message: string | null;
}

export interface TaskFormReply {
  taskForm: TaskFormOutcome;
}
