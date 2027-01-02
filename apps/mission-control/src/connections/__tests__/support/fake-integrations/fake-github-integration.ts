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
import { z } from 'zod';

import type { FakeConnectFlow } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import type { FakeGuestTokenInspector } from '#src/connections/__tests__/support/github-guest/github-guest-support.ts';
import type { FakeFollowableProjects } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import type { FakeProjectsTokenInspector } from '#src/connections/__tests__/support/projects-token-support.ts';

const fakeGithubIntegrationPropsSchema = z.object({
  flow: z.custom<FakeConnectFlow>(),
  inspector: z.custom<FakeProjectsTokenInspector>(),
  projects: z.custom<FakeFollowableProjects>(),
  guestInspector: z.custom<FakeGuestTokenInspector>(),
});

/** Offers the fake connect flow and token inspector as the `github` provider, so routes sit where GitHub's will. */
export class FakeGithubIntegration implements Integration {
  readonly id = 'github';
  readonly provider = 'github';
  private readonly capabilities: Capabilities;

  constructor(props: z.input<typeof fakeGithubIntegrationPropsSchema>) {
    const parsed = fakeGithubIntegrationPropsSchema.parse(props);
    this.capabilities = CapabilitySet.empty()
      .with(connectFlowCapability, parsed.flow)
      .with(projectsTokenCapability, parsed.inspector)
      .with(followableProjectsCapability, parsed.projects)
      .with(guestTokenCapability, parsed.guestInspector);
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}
