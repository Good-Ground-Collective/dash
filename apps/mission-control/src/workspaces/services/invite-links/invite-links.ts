import { randomBytes } from 'node:crypto';

import { z } from 'zod';

import { tokenDigest } from '#src/platform/services/token-digest/token-digest.ts';
import type {
  CreatedInvite,
  InvitePreview,
  OpenInvite,
} from '#src/workspaces/contracts/workspace-invite.ts';
import { InviteStanding } from '#src/workspaces/definitions/invite-standing/invite-standing.ts';
import type { WorkspaceRole } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import {
  InviteNotFoundError,
  InviteUnknownError,
  InviteUsedError,
} from '#src/workspaces/errors.ts';
import type {
  OpenWorkspaceInvite,
  WorkspaceInviteRepository,
} from '#src/workspaces/repositories/workspace-invites/workspace-invite-repository.ts';

const storedInviteLinksPropsSchema = z.object({
  invites: z.custom<WorkspaceInviteRepository>(),
});

export interface InviteLinks {
  /** Makes a link for the role. The returned token can't be read back later. */
  create(props: {
    workspaceId: string;
    role: WorkspaceRole;
    createdBy: string;
  }): Promise<CreatedInvite>;
  listOpen(props: { workspaceId: string }): Promise<OpenInvite[]>;
  /** Revokes the workspace's invite. Revoking one already revoked changes nothing. Throws `InviteNotFoundError` when the workspace has no such invite, and `InviteUsedError` when someone already used it. */
  revoke(props: { id: string; workspaceId: string }): Promise<void>;
  /** What the link offers. Throws the `InviteRefusedError` saying why it can't be used. */
  preview(props: { token: string }): Promise<InvitePreview>;
  /** Spends the link for someone who has an account, and makes them a member. Throws the `InviteRefusedError` saying why it can't be used. */
  redeem(props: {
    token: string;
    userId: string;
  }): Promise<{ workspaceId: string }>;
}

/** Invite links whose tokens are 32 random bytes, stored only as their hash. */
export class StoredInviteLinks implements InviteLinks {
  private readonly invites: WorkspaceInviteRepository;

  constructor(input: z.input<typeof storedInviteLinksPropsSchema>) {
    this.invites = storedInviteLinksPropsSchema.parse(input).invites;
  }

  async create(props: {
    workspaceId: string;
    role: WorkspaceRole;
    createdBy: string;
  }): Promise<CreatedInvite> {
    const token = randomBytes(32).toString('base64url');
    const invite = await this.invites.create({
      ...props,
      tokenHash: tokenDigest.of(token),
      expiresAt: new Date(Date.now() + InviteStanding.LIFETIME_MILLISECONDS),
    });
    return { ...this.toOpenInvite(invite), token };
  }

  async listOpen(props: { workspaceId: string }): Promise<OpenInvite[]> {
    const invites = await this.invites.listOpen(props);
    return invites.map((invite) => this.toOpenInvite(invite));
  }

  async revoke(props: { id: string; workspaceId: string }): Promise<void> {
    const id = z.uuid().safeParse(props.id);
    if (!id.success) {
      throw new InviteNotFoundError();
    }
    if (await this.invites.revoke(props)) {
      return;
    }

    const invite = await this.invites.findInWorkspace(props);
    if (invite === null) {
      throw new InviteNotFoundError();
    }
    if (invite.usedAt !== null) {
      throw new InviteUsedError();
    }
  }

  async preview(props: { token: string }): Promise<InvitePreview> {
    const invite = await this.invites.findByTokenHash({
      tokenHash: tokenDigest.of(props.token),
    });
    const refusal = InviteStanding.refusalOf(invite);
    if (invite === null || refusal !== null) {
      throw refusal ?? new InviteUnknownError();
    }
    return { workspaceName: invite.workspaceName, role: invite.role };
  }

  async redeem(props: {
    token: string;
    userId: string;
  }): Promise<{ workspaceId: string }> {
    const tokenHash = tokenDigest.of(props.token);
    const joined = await this.invites.redeem({
      tokenHash,
      userId: props.userId,
    });
    if (joined === null) {
      const invite = await this.invites.findByTokenHash({ tokenHash });
      throw InviteStanding.refusalOf(invite) ?? new InviteUnknownError();
    }
    return joined;
  }

  private toOpenInvite(invite: OpenWorkspaceInvite): OpenInvite {
    return {
      id: invite.id,
      role: invite.role,
      expiresAt: invite.expiresAt.toISOString(),
    };
  }
}
