import type { DeploymentBeforeOverlayWorkspaces } from '#src/objectives/__tests__/support/workspaces/deployment-before-overlay-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The people and the two other workspaces. Ada sorts before Grace, so the first of two tied rows is Ada's. */
export const personalOverlayIds = {
  ada: 'f0000000-0000-4000-8000-000000000001',
  grace: 'f0000000-0000-4000-8000-000000000002',
  /** Belongs to the two workspaces that are not the founding one, having joined the newer one first. */
  linus: 'f0000000-0000-4000-8000-000000000003',
  /** Belongs to no workspace. */
  nobody: 'f0000000-0000-4000-8000-000000000004',
  older: 'e0000000-0000-4000-8000-000000000001',
  newer: 'e0000000-0000-4000-8000-000000000002',
} as const;

const { ada, grace, linus, nobody, older, newer } = personalOverlayIds;

/** The people, workspaces and rows a deployment holds before its overlays have a workspace. */
export class PersonalOverlayDeployments {
  /** Ada and Grace in the founding workspace, which is the newest, and Ada, Grace and Linus across two others. */
  static async threeWorkspaces(
    deployment: DeploymentBeforeOverlayWorkspaces,
  ): Promise<void> {
    for (const userId of [ada, grace, linus, nobody]) {
      await deployment.addPerson(userId);
    }
    await deployment.addWorkspace({ id: older, createdAt: '2025-01-01' });
    await deployment.addWorkspace({ id: newer, createdAt: '2025-06-01' });
    await deployment.addWorkspace({
      id: foundingWorkspaceId,
      createdAt: '2026-01-01',
    });
    for (const workspaceId of [foundingWorkspaceId, older, newer]) {
      await deployment.join({ userId: ada, workspaceId });
    }
    await deployment.join({
      userId: grace,
      workspaceId: foundingWorkspaceId,
    });
    await deployment.join({ userId: grace, workspaceId: newer });
    await deployment.join({
      userId: linus,
      workspaceId: newer,
      createdAt: '2026-02-01',
    });
    await deployment.join({
      userId: linus,
      workspaceId: older,
      createdAt: '2026-03-01',
    });
  }

  static async storeOneRowPerNode(
    before: DeploymentBeforeOverlayWorkspaces,
  ): Promise<void> {
    await PersonalOverlayDeployments.threeWorkspaces(before);
    const holds = [
      [foundingWorkspaceId, 'initiative', 'held-by-founding-and-older'],
      [older, 'initiative', 'held-by-founding-and-older'],
      [newer, 'epic', 'held-by-older-and-newer'],
      [older, 'epic', 'held-by-older-and-newer'],
      [newer, 'ticket', 'held-by-newer'],
      [older, 'epic', 'held-where-no-member'],
    ] as const;
    for (const [workspaceId, level, nodeId] of holds) {
      await before.hold({ workspaceId, level, nodeId, connectedBy: ada });
    }
    for (const nodeId of [
      'held-by-founding-and-older',
      'held-by-older-and-newer',
      'held-by-newer',
      'held-nowhere',
    ]) {
      await before.addOverlay({ userId: ada, nodeId });
    }
    await before.addOverlay({
      userId: grace,
      nodeId: 'held-where-no-member',
    });
    await before.addOverlay({ userId: linus, nodeId: 'first-joined' });
    await before.addOverlay({ userId: nobody, nodeId: 'no-membership' });
    await before.addOrphan({
      userId: linus,
      nodeId: 'first-joined',
      title: 'Linus',
      orphanedAt: '2026-06-01',
      keptAt: '2026-06-02',
    });
    for (const [userId, nodeId] of [
      [ada, 'held-by-founding-and-older'],
      [ada, 'held-by-newer'],
      [ada, 'held-nowhere'],
      [nobody, 'no-membership'],
    ] as const) {
      await before.addOrphan({
        userId,
        nodeId,
        title: nodeId,
        orphanedAt: '2026-06-01',
      });
    }
  }

  static async storeSeveralPerNode(
    before: DeploymentBeforeOverlayWorkspaces,
  ): Promise<void> {
    await PersonalOverlayDeployments.threeWorkspaces(before);
    await before.addOverlay({
      userId: ada,
      nodeId: 'newer-wins',
      updatedAt: '2026-06-01',
      priority: 'P1',
      dueDate: '2027-01-01',
    });
    await before.addOverlay({
      userId: grace,
      nodeId: 'newer-wins',
      updatedAt: '2026-06-02',
    });
    for (const userId of [grace, ada]) {
      await before.addOverlay({ userId, nodeId: 'tied' });
    }
    await before.addOverlay({ userId: ada, nodeId: 'two-workspaces' });
    await before.addOverlay({ userId: linus, nodeId: 'two-workspaces' });
    const orphans = [
      [ada, 'kept-later', '2026-06-01', '2026-06-09'],
      [grace, 'kept-later', '2026-06-05', undefined],
      [ada, 'orphaned-later', '2026-06-01', '2026-06-02'],
      [grace, 'orphaned-later', '2026-06-05', undefined],
      [ada, 'tied-kept', '2026-06-05', undefined],
      [grace, 'tied-kept', '2026-06-01', '2026-06-05'],
      [grace, 'tied-unkept', '2026-06-01', undefined],
      [ada, 'tied-unkept', '2026-06-01', undefined],
    ] as const;
    for (const [userId, nodeId, orphanedAt, keptAt] of orphans) {
      await before.addOrphan({
        userId,
        nodeId,
        title: nodeId,
        orphanedAt,
        keptAt,
      });
    }
  }
}
