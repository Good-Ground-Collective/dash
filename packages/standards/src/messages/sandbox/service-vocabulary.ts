/** Why a daemon refuses to start a service today. The wire accepts any other reason. */
export const knownSandboxServiceRefusals = [
  'unknown-service',
  'already-running',
  'start-failed',
  'not-boxed',
] as const;

/** The longest reason an agent gives for wanting a service. */
export const sandboxServiceRequestReasonMax = 500;

/** The longest refusal reason a reply carries. */
export const sandboxServiceRefusalMax = 64;

/** The most problems one reply names. */
export const sandboxServiceIssuesMax = 50;
