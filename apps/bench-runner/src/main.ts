import { query } from '@anthropic-ai/claude-agent-sdk/core';
import {
  MailboxTaskArtifactPublisher,
  MailboxTaskPermissionAsk,
} from '@good-ground-collective/dash-hooks/task-runtime';

import { ReadlineLineReader } from '#src/protocol/services/line-reader/readline-line-reader.ts';
import { StreamLineWriter } from '#src/protocol/services/line-writer/stream-line-writer.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { runnerEnvironment } from '#src/run/definitions/config/runner-environment.ts';
import { MailboxAnswerPublisher } from '#src/run/services/answer-publisher/mailbox-answer-publisher.ts';
import { ExecClaudeVersionCheck } from '#src/run/services/claude-version-check/exec-claude-version-check.ts';
import { AgentSdkMessageTranslator } from '#src/run/services/sdk-message-translator/agent-sdk-message-translator.ts';
import { OwnerTaskPermissions } from '#src/run/services/task-permissions/owner-task-permissions.ts';
import { ResearchTaskPrompt } from '#src/run/services/task-prompt/research-task-prompt.ts';
import { SdkTaskResultBuilder } from '#src/run/services/task-result-builder/sdk-task-result-builder.ts';
import { AgentTaskRun } from '#src/run/services/task-run/agent-task-run.ts';

const writer = new StreamLineWriter({
  stdout: process.stdout,
  stderr: process.stderr,
});

const taskRun = new AgentTaskRun({
  reader: new ReadlineLineReader({ input: process.stdin }),
  writer,
  query,
  versionCheck: new ExecClaudeVersionCheck({
    minimum: runnerConfig.minimumClaudeVersion,
    timeoutMs: runnerConfig.claudeVersionTimeoutMs,
  }),
  translator: new AgentSdkMessageTranslator(),
  taskPrompt: new ResearchTaskPrompt(),
  resultBuilder: new SdkTaskResultBuilder({
    answerLimitBytes: runnerConfig.answerLimitBytes,
  }),
  permissions: new OwnerTaskPermissions({
    ask: new MailboxTaskPermissionAsk(),
    writer,
    mailboxRoot: runnerEnvironment.mailboxRoot,
    deadlineMarginMs: runnerConfig.permissionDeadlineMarginMs,
  }),
  answerPublisher: new MailboxAnswerPublisher({
    publisher: new MailboxTaskArtifactPublisher(),
    mailboxRoot: runnerEnvironment.mailboxRoot,
    titleLimit: runnerConfig.artifactTitleLimit,
    contentLimitBytes: runnerConfig.artifactContentLimitBytes,
  }),
  runnerVersion: runnerConfig.runnerVersion,
  sdkVersion: runnerConfig.sdkVersion,
});

const code = await taskRun.run();
process.exitCode = code;
process.stdout.write('', () => {
  process.exit(code);
});
