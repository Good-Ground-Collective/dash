import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { graceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';
import { DeploymentBeforeOverlayWorkspaces } from '#src/objectives/__tests__/support/workspaces/deployment-before-overlay-workspaces.ts';
import {
  personalOverlayIds,
  PersonalOverlayDeployments,
} from '#src/objectives/__tests__/support/workspaces/personal-overlay-deployments.ts';
import { DrizzleObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

Served.install();

const databaseUrl = inject('databaseUrl');

const { ada, grace, older } = personalOverlayIds;

describe('POST /objectives/orphans/:nodeId/resolve when the orphan is gone', () => {
  it('answers 404 to another workspace and leaves the orphan alone', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);

    const response = await Served.resolve(
      harness,
      'PVT_gone',
      { action: 'delete' },
      graceId,
    );

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'ORPHAN_NOT_FOUND' });
    expect(await Served.orphaned(harness)).toHaveLength(1);
  });

  it.each([
    ['delete', { action: 'delete' }],
    ['keep', { action: 'keep' }],
    ['reparent', { action: 'reparent', targetNodeId: 'PVT_docs' }],
  ])(
    'answers 404 when the orphan vanishes before the %s lands',
    async (_label, payload) => {
      const harness = await Served.synced();
      await Served.orphan(harness);
      const list = harness.orphans.listFor.bind(harness.orphans);
      harness.orphans.listFor = async (props) => {
        const listed = await list(props);
        harness.orphans.vanish({
          workspaceId: foundingWorkspaceId,
          nodeId: 'PVT_gone',
        });
        return listed;
      };

      const response = await Served.resolve(harness, 'PVT_gone', payload);

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: 'ORPHAN_NOT_FOUND' });
      expect(
        harness.overlays.stored.has(`${foundingWorkspaceId}/PVT_docs`),
      ).toBe(false);
    },
  );
});

describe('POST /objectives/orphans/:nodeId/resolve reparent', () => {
  it('moves every field to a target whose tracker sets none', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness, {
      parked: true,
      priority: 'P3',
      dueDate: '2027-03-01',
      manualProgress: 20,
    });

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'PVT_docs',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      overlay: {
        id: 'PVT_docs',
        parked: true,
        priority: 'P3',
        dueDate: '2027-03-01',
        manualProgress: 20,
      },
      droppedFields: [],
    });
    expect([...harness.overlays.stored.keys()]).toEqual([
      `${foundingWorkspaceId}/PVT_docs`,
    ]);
    expect(await Served.orphaned(harness)).toEqual([]);
  });

  it('drops and names the fields the target’s tracker owns', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness, {
      parked: true,
      priority: 'P3',
      dueDate: '2027-03-01',
      manualProgress: 20,
    });

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'PVT_launch',
    });

    expect(response.json()).toEqual({
      overlay: {
        id: 'PVT_launch',
        parked: true,
        priority: 'P3',
        dueDate: null,
        manualProgress: null,
      },
      droppedFields: ['dueDate', 'manualProgress'],
    });
  });
});

describe('POST /objectives/orphans/:nodeId/resolve reparent onto an owned field', () => {
  it('drops the priority a target’s tracker owns and holds none on the moved overlay', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness, { parked: false, priority: 'P3' });

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'E1',
    });

    expect(response.json()).toMatchObject({
      droppedFields: ['priority'],
      overlay: { id: 'E1', priority: null },
    });
    expect(
      harness.overlays.stored.get(`${foundingWorkspaceId}/E1`)?.priority,
    ).toBe(null);
  });
});

describe('POST /objectives/orphans/:nodeId/resolve reparent refusals', () => {
  it('answers 404 for a target outside the person’s initiatives and epics, and keeps the orphan', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'PVT_other',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'OBJECTIVE_NOT_FOUND' });
    expect(await Served.orphaned(harness)).toHaveLength(1);
  });

  it('answers 409 for a target that has an overlay, and changes nothing', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);
    await Served.patch(harness, 'PVT_docs', { parked: true });

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'PVT_docs',
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'TARGET_HAS_OVERLAY' });
    expect(await Served.orphaned(harness)).toHaveLength(1);
  });
});

describe.skipIf(databaseUrl === null)(
  'the orphan sweep after objective overlays gain a workspace',
  () => {
    let deployment: DeploymentBeforeOverlayWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeOverlayWorkspaces.open({
        serverUrl: databaseUrl!,
        name: 'dash_test_overlay_sweep',
      });
      await PersonalOverlayDeployments.threeWorkspaces(deployment);
      await deployment.hold({
        workspaceId: older,
        connectedBy: ada,
        level: 'epic',
        nodeId: 'held-where-no-member',
      });
      await deployment.addOverlay({
        userId: grace,
        nodeId: 'held-where-no-member',
      });
      await deployment.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('records an overlay placed where no connection holds its node as an orphan, and keeps the overlay', async () => {
      const sweeping = new TrackedObjectiveOrphans({
        orphans: new DrizzleObjectiveOrphanRepository({
          database: deployment!.database,
        }),
      });

      const swept = await sweeping.sweep({ now: new Date() });

      const placed = {
        nodeId: 'held-where-no-member',
        workspaceId: foundingWorkspaceId,
        updatedBy: grace,
      };
      expect(swept).toEqual({ recorded: 1, removed: 0 });
      expect(await deployment!.orphans()).toEqual([
        { ...placed, title: null, kept: false },
      ]);
      expect(await deployment!.overlays()).toEqual([placed]);
    });
  },
);
