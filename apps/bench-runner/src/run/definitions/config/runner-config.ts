/**
 * Fixed facts about this runner build. `sdkVersion` is the pin in the workspace catalog and
 * `minimumClaudeVersion` is the oldest Claude Code the pinned SDK documents for its default
 * options. A test keeps both in step with the installed SDK.
 */
export const runnerConfig = {
  runnerVersion: '0.0.0',
  sdkVersion: '0.3.353',
  minimumClaudeVersion: '2.1.326',
  protocolVersion: 1,
  answerLimitBytes: 64 * 1024,
  claudeVersionTimeoutMs: 10_000,
  artifactTitleLimit: 200,
  artifactContentLimitBytes: 2 * 1024 * 1024,
  permissionDeadlineMarginMs: 30_000,
} as const;
