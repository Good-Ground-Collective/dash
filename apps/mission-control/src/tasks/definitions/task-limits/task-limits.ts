/** The timing rules of the research task queue, in milliseconds except where a name says otherwise. */
export const taskLimits = {
  /** How long a claim holds a task before it lapses unless the bench renews it. */
  leaseTtlMs: 120_000,
  /** How often a bench renews the lease of a task it holds. */
  leaseRenewMs: 30_000,
  /** The most tasks a bench holds at once, a task waiting on a prompt included. */
  maxRunningPerBench: 2,
  /** How many of a bench's queued tasks are looked through for ones it can start. */
  offerScanLimit: 100,
  /** The longest a research task may run from its start, waiting included, on a bench whose owner chose no other. */
  taskTimeLimitMs: 1_800_000,
  /** The longest a chat's agent may work without sending anything back, on a bench whose owner chose no other. */
  chatSilenceLimitMs: 3_600_000,
  /** How long a chat waits for the owner after a turn before its runner exits, on a bench whose owner chose no other. */
  chatIdleTimeoutMs: 900_000,
  /** How long one permission prompt waits for the owner before it is denied. */
  permissionWaitMs: 900_000,
  /** How often the sweep looks for tasks whose bench went quiet. */
  sweepIntervalMs: 60_000,
  /** How long a chat stays resumable after its last message before it closes as done. */
  chatResumableMs: 7 * 24 * 60 * 60 * 1000,
} as const;
