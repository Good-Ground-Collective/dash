import { z } from 'zod';

import { AgentProfilesSignInRequiredError } from '#src/agent-profiles/errors.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  SignedInMember,
  type SignedInViewer,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const claudeTokenHolderPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** The person a route over their own Claude tokens answers to, and the workspace they are acting in. */
export class ClaudeTokenHolder {
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof claudeTokenHolderPropsSchema>) {
    this.members = new SignedInMember(
      claudeTokenHolderPropsSchema.parse(props),
    );
  }

  /** The signed-in person. Rejects with `AgentProfilesSignInRequiredError` without a person's session. */
  async of(
    request: Parameters<SignedInMember['viewerOf']>[0],
  ): Promise<SignedInViewer> {
    const viewer = await this.members.viewerOf(request);
    if (viewer === null) {
      throw new AgentProfilesSignInRequiredError();
    }
    return viewer;
  }
}
