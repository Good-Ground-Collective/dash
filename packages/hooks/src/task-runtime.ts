import { AskRedirectReason } from '#src/services/ask-redirect/ask-redirect-reason.js';

export {
  TaskArtifactPublisher,
  type TaskArtifactPublisherProps,
  type TaskDocumentRequest,
  type TaskDocumentResult,
} from '#src/services/task-artifact-publisher/task-artifact-publisher.js';
export {
  TaskPermissionAsk,
  type TaskPermissionAskProps,
  type TaskPermissionAskRequest,
  type TaskPermissionResult,
} from '#src/services/task-permission-ask/task-permission-ask.js';

/** The text that redirects `AskUserQuestion` to `ask_human`, worded as the hooks word it. */
export const askRedirectText: () => string =
  AskRedirectReason.text.bind(AskRedirectReason);
