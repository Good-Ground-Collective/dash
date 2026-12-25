import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { WorkspaceMembership } from '#src/workspaces/contracts/workspace.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const signedInMemberPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** A person working in one of their workspaces. */
export type ActiveMember = Pick<
  WorkspaceMembership,
  'userId' | 'workspaceId' | 'role'
>;

/** Who sent a request and the workspace they are acting in, for routes over a workspace's data. */
export class SignedInMember {
  private readonly person: SignedInPerson;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;

  constructor(input: z.input<typeof signedInMemberPropsSchema>) {
    const props = signedInMemberPropsSchema.parse(input);
    this.person = new SignedInPerson({ identity: props.identity });
    this.workspaces = props.workspaces;
  }

  /** The signed-in person in `workspaceId`, or in their active workspace when none is named. `null` when signed out, for a service principal, or when they aren't a member of that workspace. */
  async of(
    request: FastifyRequest,
    props: { workspaceId?: string | undefined } = {},
  ): Promise<ActiveMember | null> {
    const session = await this.person.sessionOf(request);
    if (session === null) {
      return null;
    }

    const workspaceId = props.workspaceId ?? session.workspaceId;
    if (workspaceId === null) {
      return null;
    }

    const membership = await this.workspaces.membership({
      userId: session.principalId,
      workspaceId,
    });
    return membership === null
      ? null
      : {
          userId: membership.userId,
          workspaceId: membership.workspaceId,
          role: membership.role,
        };
  }
}
