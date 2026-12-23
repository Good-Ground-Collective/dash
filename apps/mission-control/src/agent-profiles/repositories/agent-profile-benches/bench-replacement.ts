/** The whole set of benches one of a person's profiles is to run on. */
export interface BenchReplacement {
  ownerUserId: string;
  agentProfileId: string;
  benchIds: readonly string[];
  /** One of `benchIds`, or `null` when there are none. */
  defaultBenchId: string | null;
}
