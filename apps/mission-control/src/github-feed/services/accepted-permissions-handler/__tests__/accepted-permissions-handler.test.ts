import { describe, expect, it } from 'vitest';

import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { PullReviewStateSetup } from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import { AcceptedPermissionsHandler } from '#src/github-feed/services/accepted-permissions-handler/accepted-permissions-handler.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const adaAsks = {
  workspaceId: foundingWorkspaceId,
  userId: adaId,
  id: 'PR_7',
};

const delivery = {
  provider: 'github',
  deliveryId: 'delivery-1',
  event: 'installation',
  action: 'new_permissions_accepted',
  installationId: '42',
  installationChange: 'permissionsAccepted',
} as const;

describe('AcceptedPermissionsHandler handle', () => {
  it('makes the next read see the installation’s new permissions', async () => {
    const setup = new PullReviewStateSetup();
    setup.permissions.grantPullRequests('read');
    const reader = await setup.reader();
    const before = await reader.read(adaAsks);

    setup.permissions.grantPullRequests('write');
    await new AcceptedPermissionsHandler({ permissions: reader }).handle(
      delivery,
    );
    const after = await reader.read(adaAsks);

    expect(before.actions.comment.allowed).toBe(false);
    expect(after.actions.comment.allowed).toBe(true);
  });

  it('keeps what it holds for another installation', async () => {
    const setup = new PullReviewStateSetup();
    const reader = await setup.reader();
    await reader.read(adaAsks);

    await new AcceptedPermissionsHandler({ permissions: reader }).handle({
      ...delivery,
      installationId: '43',
    });
    await reader.read(adaAsks);

    expect(setup.permissions.queries).toEqual([{ installationId: '42' }]);
  });
});
