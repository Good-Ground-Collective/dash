import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { WorkspaceMembership } from '#src/workspaces/contracts/workspace.ts';
import { ActiveWorkspaceRequiredError } from '#src/workspaces/errors.ts';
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

/** A signed-in person, and the workspace they are acting in as a member, if any. */
export interface SignedInViewer {
  userId: string;
  workspaceId: string | null;
}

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
    return session === null
      ? null
      : this.memberOf({
          userId: session.principalId,
          workspaceId: props.workspaceId ?? session.workspaceId,
        });
  }

  /** The signed-in person and their active workspace, which is `null` when they have none or aren't a member of it. `null` only when signed out or for a service principal. */
  async viewerOf(request: FastifyRequest): Promise<SignedInViewer | null> {
    const session = await this.person.sessionOf(request);
    if (session === null) {
      return null;
    }

    const member = await this.memberOf({
      userId: session.principalId,
      workspaceId: session.workspaceId,
    });
    return {
      userId: session.principalId,
      workspaceId: member?.workspaceId ?? null,
    };
  }

  /** As `of`, but tells a person who has no active workspace apart: `null` only when signed out or for a service principal, and rejects with `ActiveWorkspaceRequiredError` when the person isn't a member of their active workspace. */
  async inActiveWorkspace(
    request: FastifyRequest,
  ): Promise<ActiveMember | null> {
    const session = await this.person.sessionOf(request);
    if (session === null) {
      return null;
    }

    const member = await this.memberOf({
      userId: session.principalId,
      workspaceId: session.workspaceId,
    });
    if (member === null) {
      throw new ActiveWorkspaceRequiredError();
    }
    return member;
  }

  private async memberOf(props: {
    userId: string;
    workspaceId: string | null;
  }): Promise<ActiveMember | null> {
    const { userId, workspaceId } = props;
    if (workspaceId === null) {
      return null;
    }

    const membership = await this.workspaces.membership({
      userId,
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
