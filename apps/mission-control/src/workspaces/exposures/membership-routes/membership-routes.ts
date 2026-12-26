import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  MembershipPaths,
  memberPathSchema,
  type PathMember,
  storedIdSchema,
  workspacePathSchema,
} from '#src/workspaces/exposures/membership-routes/membership-paths.ts';
import { joinedWorkspaceSchema } from '#src/workspaces/contracts/workspace-invite.ts';
import {
  memberRoleChangeSchema,
  newWorkspaceSchema,
  renamedWorkspaceSchema,
  workspaceMemberSchema,
  workspaceMembersSchema,
} from '#src/workspaces/contracts/workspace-membership.ts';
import type { WorkspacePermission } from '#src/workspaces/definitions/workspace-permissions/workspace-permissions.ts';
import {
  WorkspaceNotFoundError,
  WorkspaceSignInRequiredError,
} from '#src/workspaces/errors.ts';
import type { WorkspaceAdministrationRepository } from '#src/workspaces/repositories/workspace-administration/workspace-administration-repository.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type {
  Departure,
  MembershipChanges,
} from '#src/workspaces/services/membership-changes/membership-changes.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';
import {
  LoggingWorkspaceSwitching,
  type WorkspaceSwitching,
} from '#src/workspaces/services/workspace-switching/workspace-switching.ts';

const membershipRoutesPropsSchema = z.object({
  identity:
    z.custom<
      Pick<Identity, 'session' | 'switchWorkspace' | 'assertFreshSignIn'>
    >(),
  workspaces:
    z.custom<Pick<WorkspaceRepository, 'membership' | 'markUsed' | 'create'>>(),
  administration: z.custom<WorkspaceAdministrationRepository>(),
  authorization: z.custom<WorkspaceAuthorization>(),
  changes: z.custom<Pick<MembershipChanges, 'departed'>>(),
});

/**
 * `POST /api/workspaces` makes a workspace owned by the signed-in person and switches them to it.
 * The other routes act on the workspace in the path, whichever one the person is acting in, and
 * deleting it needs a fresh sign-in. All answer 401 without a signed-in person, and 404 for a
 * workspace they aren't in, whether or not it exists. `changes` is told of a stored departure.
 */
export class MembershipRoutes {
  private readonly identity: z.output<
    typeof membershipRoutesPropsSchema
  >['identity'];
  private readonly workspaces: z.output<
    typeof membershipRoutesPropsSchema
  >['workspaces'];
  private readonly administration: WorkspaceAdministrationRepository;
  private readonly authorization: WorkspaceAuthorization;
  private readonly changes: Pick<MembershipChanges, 'departed'>;
  private readonly person: SignedInPerson;
  private readonly switching: WorkspaceSwitching;

  constructor(input: z.input<typeof membershipRoutesPropsSchema>) {
    const props = membershipRoutesPropsSchema.parse(input);
    this.identity = props.identity;
    this.workspaces = props.workspaces;
    this.administration = props.administration;
    this.authorization = props.authorization;
    this.changes = props.changes;
    this.person = new SignedInPerson({ identity: props.identity });
    this.switching = new LoggingWorkspaceSwitching(props);
  }

  register(app: ZodFastifyInstance): void {
    this.registerCreation(app);
    this.registerWorkspaces(app);
    this.registerMembers(app);
    this.registerDepartures(app);
  }

  private registerCreation(app: ZodFastifyInstance): void {
    app.post(
      '/api/workspaces',
      {
        config: RouteWrites.browser(),
        schema: {
          body: newWorkspaceSchema,
          response: { 201: joinedWorkspaceSchema },
        },
      },
      async (request, reply) => {
        const created = await this.create(request, request.body);
        return reply.code(201).send(created);
      },
    );
  }

  private registerWorkspaces(app: ZodFastifyInstance): void {
    app.patch(
      '/api/workspaces/:id',
      {
        config: RouteWrites.browser(),
        schema: {
          params: workspacePathSchema,
          body: newWorkspaceSchema,
          response: { 200: renamedWorkspaceSchema },
        },
      },
      async (request) => {
        const { userId, workspaceId } = await this.permitted({
          request,
          id: request.params.id,
          permission: 'workspace:rename',
        });
        return this.administration.rename({
          workspaceId,
          name: request.body.name,
          renamedBy: userId,
        });
      },
    );

    app.delete(
      '/api/workspaces/:id',
      {
        config: RouteWrites.browser(),
        schema: { params: workspacePathSchema },
      },
      async (request, reply) => {
        const { userId, workspaceId } = await this.permitted({
          request,
          id: request.params.id,
          permission: 'workspace:delete',
        });
        await this.identity.assertFreshSignIn({
          headers: this.person.headersOf(request),
          action: 'delete a workspace',
        });
        const { memberIds } = await this.administration.delete({
          workspaceId,
          deletedBy: userId,
        });
        await this.announce(request, { workspaceId, userIds: memberIds });
        return reply.code(204).send();
      },
    );
  }

  private registerMembers(app: ZodFastifyInstance): void {
    app.get(
      '/api/workspaces/:id/members',
      {
        schema: {
          params: workspacePathSchema,
          response: { 200: workspaceMembersSchema },
        },
      },
      async (request) => {
        const { workspaceId } = await this.member(request, request.params.id);
        return {
          members: await this.administration.listMembers({ workspaceId }),
        };
      },
    );

    app.patch(
      '/api/workspaces/:id/members/:userId',
      {
        config: RouteWrites.browser(),
        schema: {
          params: memberPathSchema,
          body: memberRoleChangeSchema,
          response: { 200: workspaceMemberSchema },
        },
      },
      async (request) => {
        const { userId, workspaceId } = await this.permitted({
          request,
          id: request.params.id,
          permission: 'roles:assign',
        });
        return this.administration.changeRole({
          workspaceId,
          userId: MembershipPaths.memberId(request.params.userId),
          role: request.body.role,
          changedBy: userId,
        });
      },
    );
  }

  private registerDepartures(app: ZodFastifyInstance): void {
    app.delete(
      '/api/workspaces/:id/members/:userId',
      {
        config: RouteWrites.browser(),
        schema: { params: memberPathSchema },
      },
      async (request, reply) => {
        const { userId, workspaceId } = await this.permitted({
          request,
          id: request.params.id,
          permission: 'members:manage',
        });
        await this.remove(request, {
          workspaceId,
          userId: MembershipPaths.memberId(request.params.userId),
          removedBy: userId,
        });
        return reply.code(204).send();
      },
    );

    app.post(
      '/api/workspaces/:id/leave',
      {
        config: RouteWrites.browser(),
        schema: { params: workspacePathSchema },
      },
      async (request, reply) => {
        const { userId, workspaceId } = await this.member(
          request,
          request.params.id,
        );
        await this.remove(request, { workspaceId, userId, removedBy: userId });
        return reply.code(204).send();
      },
    );
  }

  private async create(
    request: FastifyRequest,
    workspace: { name: string },
  ): Promise<{ workspaceId: string; switched: boolean }> {
    const userId = await this.signedIn(request);
    const { id: workspaceId } = await this.workspaces.create({
      name: workspace.name,
      ownerUserId: userId,
    });
    const switched = await this.switching.switchTo({
      headers: this.person.headersOf(request),
      userId,
      workspaceId,
      log: request.log,
    });
    return { workspaceId, switched };
  }

  private async remove(
    request: FastifyRequest,
    removal: { workspaceId: string; userId: string; removedBy: string },
  ): Promise<void> {
    await this.administration.removeMember(removal);
    await this.announce(request, {
      workspaceId: removal.workspaceId,
      userIds: [removal.userId],
    });
  }

  private async announce(
    request: FastifyRequest,
    departure: Departure,
  ): Promise<void> {
    try {
      await this.changes.departed(departure);
    } catch (error) {
      request.log.error(
        { err: error, departure },
        'A departure from a workspace was stored, but not everything acted on it',
      );
    }
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new WorkspaceSignInRequiredError();
    }
    return userId;
  }

  /** Throws `WorkspaceNotFoundError` alike for another person's workspace, one that doesn't exist and an id that names none. */
  private async member(
    request: FastifyRequest,
    id: string,
  ): Promise<PathMember> {
    const userId = await this.signedIn(request);
    const workspaceId = storedIdSchema.safeParse(id);
    const membership = workspaceId.success
      ? await this.workspaces.membership({
          userId,
          workspaceId: workspaceId.data,
        })
      : null;
    if (membership === null) {
      throw new WorkspaceNotFoundError();
    }
    return { userId, workspaceId: membership.workspaceId };
  }

  private async permitted(props: {
    request: FastifyRequest;
    id: string;
    permission: WorkspacePermission;
  }): Promise<PathMember> {
    const { workspaceId } = await this.member(props.request, props.id);
    return this.authorization.require({
      request: props.request,
      permission: props.permission,
      workspaceId,
    });
  }
}
