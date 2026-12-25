import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type {
  Identity,
  PrincipalSession,
} from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  activeWorkspaceChoiceSchema,
  myWorkspacesSchema,
} from '#src/workspaces/contracts/workspace.ts';
import type { WorkspaceRolePermissions } from '#src/workspaces/definitions/workspace-roles/workspace-role-permissions.ts';
import {
  WorkspaceNotFoundError,
  WorkspaceSignInRequiredError,
} from '#src/workspaces/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const workspaceRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session' | 'switchWorkspace'>>(),
  workspaces:
    z.custom<
      Pick<WorkspaceRepository, 'listForPerson' | 'membership' | 'markUsed'>
    >(),
  roles: z.custom<WorkspaceRolePermissions>(),
});

/**
 * `GET /api/workspaces/mine` returns the signed-in person's workspaces and the one they are acting in,
 * which is `null` when they aren't in it. Each workspace carries the person's permissions there.
 * `POST /api/workspaces/active` switches their web session, or their phone's device token, to another
 * of their workspaces and, once switched, records it as the last one used.
 * Both answer 401 without a signed-in person, and a switch to a workspace they aren't in answers
 * 404, whether or not it exists.
 */
export class WorkspaceRoutes {
  private readonly identity: Pick<Identity, 'session' | 'switchWorkspace'>;
  private readonly workspaces: Pick<
    WorkspaceRepository,
    'listForPerson' | 'membership' | 'markUsed'
  >;
  private readonly roles: WorkspaceRolePermissions;
  private readonly person: SignedInPerson;

  constructor(input: z.input<typeof workspaceRoutesPropsSchema>) {
    const props = workspaceRoutesPropsSchema.parse(input);
    this.identity = props.identity;
    this.workspaces = props.workspaces;
    this.roles = props.roles;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/workspaces/mine',
      { schema: { response: { 200: myWorkspacesSchema } } },
      async (request) => {
        const session = await this.signedIn(request);
        const workspaces = await this.workspaces.listForPerson({
          userId: session.principalId,
        });
        const active = workspaces.find(({ id }) => id === session.workspaceId);
        return {
          workspaces: workspaces.map((workspace) => ({
            ...workspace,
            permissions: [...this.roles.permissionsOf(workspace.role)],
          })),
          activeWorkspaceId: active?.id ?? null,
        };
      },
    );

    app.post(
      '/api/workspaces/active',
      {
        config: RouteWrites.browser(),
        schema: { body: activeWorkspaceChoiceSchema },
      },
      async (request, reply) => {
        const session = await this.signedIn(request);
        await this.switchTo({
          request,
          userId: session.principalId,
          workspaceId: request.body.workspaceId,
        });
        return reply.code(204).send();
      },
    );
  }

  private async switchTo(props: {
    request: FastifyRequest;
    userId: string;
    workspaceId: string;
  }): Promise<void> {
    const workspaceId = z.uuid().safeParse(props.workspaceId);
    const membership = workspaceId.success
      ? await this.workspaces.membership({
          userId: props.userId,
          workspaceId: workspaceId.data,
        })
      : null;
    if (membership === null) {
      throw new WorkspaceNotFoundError();
    }

    const switched = await this.identity.switchWorkspace({
      headers: this.person.headersOf(props.request),
      workspaceId: membership.workspaceId,
    });
    if (!switched) {
      throw new WorkspaceSignInRequiredError();
    }

    await this.workspaces.markUsed({
      userId: props.userId,
      workspaceId: membership.workspaceId,
    });
  }

  private async signedIn(request: FastifyRequest): Promise<PrincipalSession> {
    const session = await this.person.sessionOf(request);
    if (session === null) {
      throw new WorkspaceSignInRequiredError();
    }
    return session;
  }
}
