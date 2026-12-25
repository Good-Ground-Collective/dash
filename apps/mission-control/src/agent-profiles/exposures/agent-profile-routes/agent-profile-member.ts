import { z } from 'zod';

import { AgentProfilesSignInRequiredError } from '#src/agent-profiles/errors.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const agentProfileMemberPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** The person a route over a workspace's agents answers to, in their active workspace. */
export class AgentProfileMember {
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof agentProfileMemberPropsSchema>) {
    this.members = new SignedInMember(
      agentProfileMemberPropsSchema.parse(props),
    );
  }

  /** Rejects with `AgentProfilesSignInRequiredError` without a person's session, and with `ActiveWorkspaceRequiredError` when they aren't in their active workspace. */
  async of(
    request: Parameters<SignedInMember['inActiveWorkspace']>[0],
  ): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new AgentProfilesSignInRequiredError();
    }
    return member;
  }
}
