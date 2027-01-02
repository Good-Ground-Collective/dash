/** Settings that name a model or an effort were sent with a message to a chat whose bench does not report that it takes them, or was removed. Nothing was stored. Fastify answers with `statusCode` and `code`. */
export class TaskBenchNoChatSettingsError extends Error {
  override name = 'TaskBenchNoChatSettingsError';
  readonly statusCode = 422;
  readonly code = 'TASK_BENCH_NO_CHAT_SETTINGS';

  constructor() {
    super(
      "This chat's bench can't change the model or effort, so the message was not sent.",
    );
  }
}
