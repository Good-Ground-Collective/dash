import { type AuthContext, getCurrentAdapter } from 'better-auth';
import { z } from 'zod';

import { principalKindSchema } from '#src/auth/contracts/principal.ts';
import { ServicePrincipalForbiddenError } from '#src/auth/errors.ts';
import type { FreshSession } from '#src/auth/services/fresh-session/fresh-session.ts';

/** The part of Better Auth's session Dash reads to authorise an owner. */
const ownerSessionSchema = z.object({
  user: z.object({ id: z.uuid(), kind: principalKindSchema }),
  session: z.object({
    createdAt: z.coerce.date(),
    activeWorkspaceId: z.uuid().nullish(),
  }),
});

/** The person behind a Better Auth session, for endpoints only a person may call. */
export interface SessionOwner {
  /** The signed-in person's id. Rejects with `ServicePrincipalForbiddenError` for a service principal, which never holds a session but is refused all the same. `action` completes “Only a person can …”. */
  person(props: { session: AuthContext['session']; action: string }): string;
  /** The signed-in person's id, once their sign-in is fresh enough to change credentials. Rejects with `SessionNotFreshError` otherwise. */
  freshPerson(props: {
    session: AuthContext['session'];
    action: string;
  }): string;
  /** The workspace the signed-in person's session is acting in, or `null` when it names none or they aren't a member of it. Refuses a service principal as `person` does. */
  workspaceOf(props: {
    context: AuthContext;
    session: AuthContext['session'];
    action: string;
  }): Promise<string | null>;
}

export class FreshSessionOwner implements SessionOwner {
  private readonly freshSession: FreshSession;

  constructor(props: { freshSession: FreshSession }) {
    this.freshSession = props.freshSession;
  }

  person(props: { session: AuthContext['session']; action: string }): string {
    return this.owner(props).user.id;
  }

  freshPerson(props: {
    session: AuthContext['session'];
    action: string;
  }): string {
    const owner = this.owner(props);
    this.freshSession.assert(owner.session);
    return owner.user.id;
  }

  async workspaceOf(props: {
    context: AuthContext;
    session: AuthContext['session'];
    action: string;
  }): Promise<string | null> {
    const { user, session } = this.owner(props);
    const workspaceId = session.activeWorkspaceId ?? null;
    if (workspaceId === null) {
      return null;
    }

    const adapter = await getCurrentAdapter(props.context.adapter);
    const memberships = await adapter.count({
      model: 'workspaceMember',
      where: [
        { field: 'userId', value: user.id },
        { field: 'workspaceId', value: workspaceId },
      ],
    });
    return memberships > 0 ? workspaceId : null;
  }

  private owner(props: {
    session: AuthContext['session'];
    action: string;
  }): z.infer<typeof ownerSessionSchema> {
    const owner = ownerSessionSchema.parse(props.session);
    if (owner.user.kind !== principalKindSchema.enum.user) {
      throw new ServicePrincipalForbiddenError({ action: props.action });
    }
    return owner;
  }
}
