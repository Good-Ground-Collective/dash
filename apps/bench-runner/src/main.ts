import { runnerConfig } from '#src/config/runner-config.ts';
import { ReadlineLineReader } from '#src/protocol/line-reader.ts';
import { StreamLineWriter } from '#src/protocol/line-writer.ts';
import { ExecClaudeVersion } from '#src/run/claude-version.ts';
import { AgentSdkMessages } from '#src/run/sdk-messages.ts';
import { ResearchTaskPrompt } from '#src/run/task-prompt.ts';
import { TaskResultBuilder } from '#src/run/task-result-builder.ts';
import { AgentTaskRun } from '#src/run/task-run.ts';
import { query } from '@anthropic-ai/claude-agent-sdk/core';

const taskRun = new AgentTaskRun({
  reader: new ReadlineLineReader({ input: process.stdin }),
  writer: new StreamLineWriter({
    stdout: process.stdout,
    stderr: process.stderr,
  }),
  query,
  claudeVersion: new ExecClaudeVersion({
    minimum: runnerConfig.minimumClaudeVersion,
    timeoutMs: runnerConfig.claudeVersionTimeoutMs,
  }),
  messages: new AgentSdkMessages(),
  prompts: new ResearchTaskPrompt(),
  results: new TaskResultBuilder({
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
