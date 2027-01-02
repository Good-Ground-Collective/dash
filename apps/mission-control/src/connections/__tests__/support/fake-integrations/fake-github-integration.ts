import {
  type Capabilities,
  type Capability,
  CapabilitySet,
  connectFlowCapability,
  followableProjectsCapability,
  guestTokenCapability,
  type Integration,
  projectsTokenCapability,
} from '@dash/integrations-core';

import type { FakeConnectFlow } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import type { FakeGuestTokenInspector } from '#src/connections/__tests__/support/github-guest/github-guest-support.ts';
import type { FakeFollowableProjects } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import type { FakeProjectsTokenInspector } from '#src/connections/__tests__/support/projects-token-support.ts';

/** Offers the fake connect flow and token inspector as the `github` provider, so routes sit where GitHub's will. */
export class FakeGithubIntegration implements Integration {
  readonly id = 'github';
  readonly provider = 'github';
  private readonly capabilities: Capabilities;

  constructor(props: {
    flow: FakeConnectFlow;
    inspector: FakeProjectsTokenInspector;
    projects: FakeFollowableProjects;
    guestInspector: FakeGuestTokenInspector;
  }) {
    this.capabilities = CapabilitySet.empty()
      .with(connectFlowCapability, props.flow)
      .with(projectsTokenCapability, props.inspector)
      .with(followableProjectsCapability, props.projects)
      .with(guestTokenCapability, props.guestInspector);
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}
