import { z } from 'zod';

import type { LineReader } from '#src/protocol/services/line-reader/line-reader.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { AgentQuery } from '#src/run/definitions/agent-query/agent-query.ts';
import type { ClaudeVersionCheck } from '#src/run/services/claude-version-check/claude-version-check.ts';
import type { SdkMessageTranslator } from '#src/run/services/sdk-message-translator/sdk-message-translator.ts';
import type { AnswerPublisher } from '#src/run/services/answer-publisher/answer-publisher.ts';
import type { TaskPermissions } from '#src/run/services/task-permissions/task-permissions.ts';
import type { TaskPrompt } from '#src/run/services/task-prompt/task-prompt.ts';
import type { TaskResultBuilder } from '#src/run/services/task-result-builder/task-result-builder.ts';

export const agentTaskRunPropsSchema = z.object({
  reader: z.custom<LineReader>().describe('Where the daemon writes its lines.'),
  writer: z
    .custom<LineWriter>()
    .describe('Where protocol lines and diagnostics go.'),
  query: z
    .custom<AgentQuery>()
    .describe('The Agent SDK query the research runs on.'),
  versionCheck: z
    .custom<ClaudeVersionCheck>()
    .describe('Refuses a claude older than the SDK supports.'),
  translator: z
    .custom<SdkMessageTranslator>()
    .describe('Turns SDK messages into protocol lines and summaries.'),
  taskPrompt: z
    .custom<TaskPrompt>()
    .describe('Writes the prompt and instructions.'),
  resultBuilder: z
    .custom<TaskResultBuilder>()
    .describe('Builds the one result line.'),
  permissions: z
    .custom<TaskPermissions>()
    .describe('Decides each tool call that needs permission.'),
  answerPublisher: z
    .custom<AnswerPublisher>()
    .describe('Publishes the answer to Dash.'),
  runnerVersion: z.string().min(1).describe('The version of this runner.'),
  sdkVersion: z.string().min(1).describe('The version of the pinned SDK.'),
});

export type AgentTaskRunProps = z.infer<typeof agentTaskRunPropsSchema>;
