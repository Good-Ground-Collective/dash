/** An agent profile as far as running work as it is concerned. A profile with no benches may run on any of its owner's. */
export interface AssignedAgentProfile {
  id: string;
  name: string;
  archived: boolean;
  benches: { benchId: string; isDefault: boolean }[];
}
