import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { InMemoryServicePrincipalRepository } from '#src/auth/__tests__/support/in-memory-service-principals.ts';

/** The person who owns every reporting service account these tests create. */
export const reporterOwnerId = '00000000-0000-4000-8000-0000000000a1';

/** Service principals in memory that `reporterOwnerId` owns, one for each id that reports. */
export class ReporterOwners {
  static async of(
    reporterIds: readonly string[],
  ): Promise<InMemoryServicePrincipalRepository> {
    const principals = new InMemoryServicePrincipalRepository();
    for (const [index, id] of reporterIds.entries()) {
      await principals.create({
        id,
        email: `reporter-${index}@example.com`,
        name: `Reporter ${index}`,
        ownerUserId: reporterOwnerId,
        workspaceId: foundingWorkspaceId,
        benchId: null,
        agentName: `reporter-${index}`,
        description: 'Reports heartbeats',
        hue: 'neutral',
        scopes: ['heartbeat:write'],
      });
    }
    return principals;
  }
}
