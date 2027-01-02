/**
 * Fixed facts about this runner build. `sdkVersion` is the pin in the workspace catalog and
 * `minimumClaudeVersion` is the oldest Claude Code the pinned SDK documents for its default
 * options. A test keeps both in step with the installed SDK.
 */
export const runnerConfig = {
  runnerVersion: '0.0.0',
  sdkVersion: '0.3.353',
  minimumClaudeVersion: '2.1.326',
  answerLimitBytes: 64 * 1024,
  claudeVersionTimeoutMs: 10_000,
  artifactTitleLimit: 200,
  artifactContentLimitBytes: 2 * 1024 * 1024,
  permissionDeadlineMarginMs: 30_000,
  stepMessagesTimeoutMs: 3_000,
  chatSettingsTimeoutMs: 2_000,
  textDeltaIntervalMs: 150,
  toolInputLimitBytes: 16 * 1024,
  textLimitBytes: 64 * 1024,
  stdoutLineLimitBytes: 256 * 1024,
  turnErrorLimitBytes: 4 * 1024,
  turnErrorLimitCount: 10,
  sessionOptionsModelLimit: 50,
  sessionOptionsCommandLimit: 500,
  sessionOptionsAliasLimit: 10,
  sessionOptionsNameLimitBytes: 128,
  sessionOptionsDescriptionLimitBytes: 256,
  sessionOptionsArgumentHintLimitBytes: 128,
  defaultIdleTimeoutMs: 15 * 60_000,
  missionStatusTimeoutMs: 30_000,
  missionStatusMaxBytes: 4 * 1024 * 1024,
  missionBackoffMinMs: 60_000,
  missionBackoffMaxMs: 15 * 60_000,
  missionCommandTimeoutMs: 30_000,
  missionStopLimitMs: 30 * 60_000,
} as const;
