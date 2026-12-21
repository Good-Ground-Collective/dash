import { query } from '@anthropic-ai/claude-agent-sdk/core';

import { ReadlineLineReader } from '#src/protocol/services/line-reader/readline-line-reader.ts';
import { StreamLineWriter } from '#src/protocol/services/line-writer/stream-line-writer.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { ExecClaudeVersionCheck } from '#src/run/services/claude-version-check/exec-claude-version-check.ts';
import { AgentSdkMessageTranslator } from '#src/run/services/sdk-message-translator/agent-sdk-message-translator.ts';
import { ResearchTaskPrompt } from '#src/run/services/task-prompt/research-task-prompt.ts';
import { SdkTaskResultBuilder } from '#src/run/services/task-result-builder/sdk-task-result-builder.ts';
import { AgentTaskRun } from '#src/run/services/task-run/agent-task-run.ts';

const taskRun = new AgentTaskRun({
  reader: new ReadlineLineReader({ input: process.stdin }),
  writer: new StreamLineWriter({
    stdout: process.stdout,
    stderr: process.stderr,
  }),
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
  runnerVersion: runnerConfig.runnerVersion,
  sdkVersion: runnerConfig.sdkVersion,
});

const code = await taskRun.run();
process.exitCode = code;
process.stdout.write('', () => {
  process.exit(code);
});
