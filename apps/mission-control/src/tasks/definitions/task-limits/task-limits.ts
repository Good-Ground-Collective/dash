/** The timing rules of the research task queue, in milliseconds except where a name says otherwise. */
export const taskLimits = {
  /** How long a claim holds a task before it lapses unless the bench renews it. */
  leaseTtlMs: 120_000,
  /** How often a bench renews the lease of a task it holds. */
  leaseRenewMs: 30_000,
  /**
   * The slots a bench has when its owner chose no other number: the summed weight of the tasks it
   * holds at once, a task waiting on a prompt included.
   */
  maxRunningPerBench: 2,
  /** How many of a bench's oldest queued tasks are looked through for ones it can start. A task behind that many others that wait for a Claude token is not offered until some of them leave the queue. The bound keeps every offers poll to one small read, and a backlog that large needs its owner to add or repair a token anyway. */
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
