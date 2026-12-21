/**
 * Fixed facts about this runner build. `sdkVersion` is the pin in the workspace catalog and
 * `minimumClaudeVersion` is the Claude Code release that SDK version ships with, which is the
 * oldest `claude` the SDK is tested against. A test keeps both in step with the installed SDK.
 */
export const runnerConfig = {
  runnerVersion: '0.0.0',
  sdkVersion: '0.3.353',
  minimumClaudeVersion: '2.1.353',
  protocolVersion: 1,
  answerLimitBytes: 64 * 1024,
  claudeVersionTimeoutMs: 10_000,
} as const;
