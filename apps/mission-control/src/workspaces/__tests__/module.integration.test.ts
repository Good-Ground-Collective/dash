import { afterAll, beforeAll, beforeEach, describe, inject } from 'vitest';

import { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { InviteFailureCases } from '#src/workspaces/__tests__/support/invites/invite-failure-cases.ts';
import { InvitePersonaCases } from '#src/workspaces/__tests__/support/invites/invite-persona-cases.ts';
import { InviteRaceCases } from '#src/workspaces/__tests__/support/invites/invite-race-cases.ts';
import { InviteRefusalCases } from '#src/workspaces/__tests__/support/invites/invite-refusal-cases.ts';
import { SharedWorkCases } from '#src/workspaces/__tests__/support/memberships/shared-work-cases.ts';
import { MembershipDepartureCases } from '#src/workspaces/__tests__/support/memberships/membership-departure-cases.ts';
import { MembershipNeedsYouCases } from '#src/workspaces/__tests__/support/memberships/membership-needs-you-cases.ts';
import { MembershipInviteCases } from '#src/workspaces/__tests__/support/memberships/membership-invite-cases.ts';
import { MembershipRaceCases } from '#src/workspaces/__tests__/support/memberships/membership-race-cases.ts';
import { MembershipRosterCases } from '#src/workspaces/__tests__/support/memberships/membership-roster-cases.ts';
import { WorkspaceDeletionCases } from '#src/workspaces/__tests__/support/memberships/workspace-deletion-cases.ts';

const databaseUrl = inject('databaseUrl');

describe.skipIf(databaseUrl === null)('workspaces in Postgres', () => {
  let opened: InviteDeployment | undefined;
  const deployment = (): InviteDeployment => opened!;

  beforeAll(async () => {
    if (databaseUrl !== null) {
      opened = await InviteDeployment.open({
        serverUrl: databaseUrl,
        name: 'dash_test_invite_links',
      });
    }
  });
  beforeEach(async () => {
    await opened?.reset();
  });
  afterAll(async () => {
    await opened?.close();
  });

  InvitePersonaCases.define(deployment);
  InviteRefusalCases.define(deployment);
  InviteFailureCases.define(deployment);
  InviteRaceCases.define(deployment);
  MembershipDepartureCases.define(deployment);
  MembershipInviteCases.define(deployment);
  MembershipNeedsYouCases.define(deployment);
  MembershipRaceCases.define(deployment);
  MembershipRosterCases.define(deployment);
  WorkspaceDeletionCases.define(deployment);
  SharedWorkCases.define(deployment);
});
