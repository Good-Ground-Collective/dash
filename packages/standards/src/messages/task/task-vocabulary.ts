/** The kinds of task a bench runs today. The wire accepts any other kind, and a daemon refuses one it does not know. */
export const knownTaskKinds = ['research', 'chat'] as const;

/** Whose work a task is, which decides the credentials its run uses. The wire accepts any other value, and a daemon refuses one it does not know. */
export const knownTaskWorkTypes = ['agent', 'personal'] as const;

/** Where a task runs: in its own container, or on the bench itself. The wire accepts any other value, and a reader refuses one it does not know, never reading it as `host`. */
export const knownTaskSandboxModes = ['container', 'host'] as const;

/** What a task may reach: the internet alone, or the bench and its local network as well. The wire accepts any other value, and a reader treats one it does not know as `internet`, never as `local`. */
export const knownTaskNetworkModes = ['internet', 'local'] as const;

/** The effort levels a chat can ask for today. The wire accepts any other level, and a reader treats one it does not know as absent, which is Claude Code's default. */
export const knownTaskEffortLevels = [
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;

/** The states a running task reports. The wire accepts any other state, so a newer bench never breaks an older reader. */
export const knownTaskStates = [
  'starting',
  'running',
  'waiting-on-you',
  'resumable',
] as const;

/** How a task ends. */
export const knownTaskOutcomes = ['done', 'failed', 'cancelled'] as const;

/** The failure codes a bench reports today. The wire accepts any other code. */
export const knownTaskFailureCodes = [
  'time_limit',
  'runner_error',
  'plugin_error',
  'no_clone',
  'toolchain_missing',
  'artifact_refused',
  'daemon_restarted',
  'unknown_kind',
  'claude_auth_failed',
  'credentials_unavailable',
  'credentials_revoked',
  'sandbox_image_failed',
  'sandbox_service_unhealthy',
  'stack_file_invalid',
  'host_not_supported',
  'unknown_sandbox',
  'sandbox_network_failed',
  'host_chat_ended',
] as const;

/** What Claude says about a token's rate limit today. The wire accepts any other status. */
export const knownTaskRateLimitStatuses = [
  'allowed',
  'allowed_warning',
  'rejected',
] as const;

/** The Claude rate-limit windows a reading names today. The wire accepts any other name. */
export const knownTaskRateLimitTypes = [
  'five_hour',
  'seven_day',
  'seven_day_opus',
  'seven_day_sonnet',
  'seven_day_overage_included',
  'overage',
] as const;

/** The longest question, in characters. */
export const taskQuestionMax = 4000;

/** The most earlier turns one task carries. */
export const taskEarlierMax = 10;

/** The longest answer, as 64 KiB counted in characters, not bytes. Zod counts 16-bit code units, while a JSON Schema `maxLength` and the Go decoder count code points, so a sender keeps an answer within 65,536 16-bit units to satisfy every reader. */
export const taskAnswerMax = 65536;

/** The longest a permission question may wait, in seconds: 15 minutes plus a minute of slack. */
export const taskPermissionWaitMaxSeconds = 960;

/** The longest progress summary, in characters. */
export const taskSummaryMax = 500;

/** The longest failure message, in characters. */
export const taskFailureMessageMax = 2000;

/** The longest open string for a kind, work type, sandbox mode, network mode, effort level, state, failure code, rate-limit status or rate-limit type, in characters. */
export const taskOpenStringMax = 64;

/** The longest model name, in characters. */
export const taskModelMax = 256;

/** The most tickets a mission has in flight at once. */
export const taskMissionTicketsInFlightMax = 20;

/** The most slots one task takes: a mission takes one for itself and one per ticket in flight. */
export const taskSlotsMax = taskMissionTicketsInFlightMax + 1;
