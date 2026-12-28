import { z } from 'zod';

import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';

const fixedWorkspaceTimeZonesPropsSchema = z.object({
  zones: z.record(z.string(), z.string()).default({}),
  fallback: z.string().default('UTC'),
});

/** Workspaces whose zones a test sets; one it did not name reads as `fallback`. */
export class FixedWorkspaceTimeZones implements WorkspaceTimeZoneReader {
  private readonly zones: Readonly<Record<string, string>>;
  private readonly fallback: string;

  constructor(props: z.input<typeof fixedWorkspaceTimeZonesPropsSchema>) {
    const parsed = fixedWorkspaceTimeZonesPropsSchema.parse(props);
    this.zones = parsed.zones;
    this.fallback = parsed.fallback;
  }

  async zone(props: { workspaceId: string }): Promise<string> {
    return this.zones[props.workspaceId] ?? this.fallback;
  }
}
