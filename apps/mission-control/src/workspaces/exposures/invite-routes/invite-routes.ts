import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  deviceBearerPattern,
  type Identity,
} from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  createdInviteSchema,
  type InviteToken,
  invitePreviewSchema,
  inviteTokenSchema,
  type JoinedWorkspace,
  joinedWorkspaceSchema,
  newInviteSchema,
  openInvitesSchema,
} from '#src/workspaces/contracts/workspace-invite.ts';
import { WorkspaceSignInRequiredError } from '#src/workspaces/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { InviteLinks } from '#src/workspaces/services/invite-links/invite-links.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const inviteRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session' | 'switchWorkspace'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership' | 'markUsed'>>(),
  authorization: z.custom<WorkspaceAuthorization>(),
  links: z.custom<InviteLinks>(),
});

const invitePathSchema = z.object({ id: z.string() });

/**
 * `/api/workspaces/invites` makes, lists and revokes the active workspace's invite links, for
 * someone whose role there holds `invites:manage`. `POST …/preview` is public and says what a
 * link offers. `POST …/join` spends a link for the signed-in person, then switches them to that
 * workspace, saying whether the switch took: the membership stands either way. A new person signs
 * up through `POST /api/auth/invites/begin` instead.
 */
export class InviteRoutes {
  private readonly identity: Pick<Identity, 'session' | 'switchWorkspace'>;
  private readonly workspaces: Pick<WorkspaceRepository, 'markUsed'>;
  private readonly authorization: WorkspaceAuthorization;
  private readonly links: InviteLinks;
  private readonly person: SignedInPerson;
  private readonly members: SignedInMember;

  constructor(input: z.input<typeof inviteRoutesPropsSchema>) {
    const props = inviteRoutesPropsSchema.parse(input);
    this.identity = props.identity;
    this.workspaces = props.workspaces;
    this.authorization = props.authorization;
    this.links = props.links;
    this.person = new SignedInPerson({ identity: props.identity });
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    this.registerManagement(app);
    this.registerRedemption(app);
  }

  private registerManagement(app: ZodFastifyInstance): void {
    app.post(
      '/api/workspaces/invites',
      {
        config: RouteWrites.browser(),
        schema: {
          body: newInviteSchema,
          response: { 201: createdInviteSchema },
        },
      },
      async (request, reply) => {
        const { userId, workspaceId } = await this.manager(request);
        const created = await this.links.create({
          workspaceId,
          role: request.body.role,
          createdBy: userId,
        });
        return reply.code(201).send(created);
      },
    );

    app.get(
      '/api/workspaces/invites',
      { schema: { response: { 200: openInvitesSchema } } },
      async (request) => {
        const { workspaceId } = await this.manager(request);
        return { invites: await this.links.listOpen({ workspaceId }) };
      },
    );

    app.delete(
      '/api/workspaces/invites/:id',
      {
        config: RouteWrites.browser(),
        schema: { params: invitePathSchema },
      },
      async (request, reply) => {
        const { workspaceId } = await this.manager(request);
        await this.links.revoke({ id: request.params.id, workspaceId });
        return reply.code(204).send();
      },
    );
  }

  private registerRedemption(app: ZodFastifyInstance): void {
    app.post(
      '/api/workspaces/invites/preview',
      {
        config: RouteWrites.browser(),
        schema: {
          body: inviteTokenSchema,
          response: { 200: invitePreviewSchema },
        },
      },
      async (request) => {
        await this.verifyDeviceBearer(request);
        return this.links.preview(request.body);
      },
    );

    app.post(
      '/api/workspaces/invites/join',
      {
        config: RouteWrites.browser(),
        schema: {
          body: inviteTokenSchema,
          response: { 200: joinedWorkspaceSchema },
        },
      },
      async (request) => this.join(request),
    );
  }

  private async join(
    request: FastifyRequest<{ Body: InviteToken }>,
  ): Promise<JoinedWorkspace> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new WorkspaceSignInRequiredError();
    }

    const { workspaceId } = await this.links.redeem({
      token: request.body.token,
      userId,
    });
    const switched = await this.identity.switchWorkspace({
      headers: this.person.headersOf(request),
      workspaceId,
    });
    if (switched) {
      await this.workspaces.markUsed({ userId, workspaceId });
    }
    return { workspaceId, switched };
  }

  /** A device bearer skips the Origin check, so even the public preview refuses one that signs nobody in. */
  private async verifyDeviceBearer(request: FastifyRequest): Promise<void> {
    const carried = deviceBearerPattern.test(
      request.headers.authorization ?? '',
    );
    if (carried && (await this.person.of(request)) === null) {
      throw new WorkspaceSignInRequiredError();
    }
  }

  /** Who may manage invites here. A person who has left their active workspace is told that, not to sign in again. */
  private async manager(
    request: FastifyRequest,
  ): Promise<{ userId: string; workspaceId: string }> {
    if ((await this.members.inActiveWorkspace(request)) === null) {
      throw new WorkspaceSignInRequiredError();
    }
    return this.authorization.require({
      request,
      permission: 'invites:manage',
    });
  }
}
