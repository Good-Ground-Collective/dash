import type {
  BetterAuthPluginDBSchema,
  DBTransactionAdapter,
} from 'better-auth';

import {
  type InviteState,
  inviteStateSchema,
} from '#src/workspaces/contracts/workspace-invite.ts';

const inviteModel = 'workspaceInvite';

export interface EnrolmentInviteRepository {
  /** The Better Auth model this reads and writes, for a plugin to declare. `redeem` also writes `workspaceMember`, which the setup plugin declares. */
  readonly schema: BetterAuthPluginDBSchema;
  findByTokenHash(props: {
    adapter: DBTransactionAdapter;
    tokenHash: string;
  }): Promise<InviteState | null>;
  findById(props: {
    adapter: DBTransactionAdapter;
    id: string;
  }): Promise<InviteState | null>;
  /** Spends an open invite and makes the new person a member with its role, both through `adapter` so they join its transaction. `false`, writing nothing, when the invite isn't open. */
  redeem(props: {
    adapter: DBTransactionAdapter;
    invite: InviteState;
    userId: string;
  }): Promise<boolean>;
}

/**
 * Invites as a new person's passkey registration sees them, through Better Auth's adapter so that
 * spending the invite commits with their account or not at all.
 * `WorkspaceInviteRepository.redeem` spends an invite for someone who already has an account, so
 * the two must agree on what makes an invite open.
 */
export class AdapterInviteRepository implements EnrolmentInviteRepository {
  readonly schema: BetterAuthPluginDBSchema = {
    [inviteModel]: {
      fields: {
        workspaceId: { type: 'string', required: true },
        role: { type: 'string', required: true },
        tokenHash: { type: 'string', required: true, unique: true },
        createdBy: { type: 'string', required: true },
        expiresAt: { type: 'date', required: true },
        usedAt: { type: 'date', required: false },
        usedBy: { type: 'string', required: false },
        revokedAt: { type: 'date', required: false },
        createdAt: { type: 'date', required: true },
      },
    },
  };

  async findByTokenHash(props: {
    adapter: DBTransactionAdapter;
    tokenHash: string;
  }): Promise<InviteState | null> {
    return this.find({
      adapter: props.adapter,
      field: 'tokenHash',
      value: props.tokenHash,
    });
  }

  async findById(props: {
    adapter: DBTransactionAdapter;
    id: string;
  }): Promise<InviteState | null> {
    return this.find({
      adapter: props.adapter,
      field: 'id',
      value: props.id,
    });
  }

  async redeem(props: {
    adapter: DBTransactionAdapter;
    invite: InviteState;
    userId: string;
  }): Promise<boolean> {
    const now = new Date();
    const spent = await props.adapter.updateMany({
      model: inviteModel,
      where: [
        { field: 'id', value: props.invite.id },
        { field: 'usedAt', value: null },
        { field: 'revokedAt', value: null },
        { field: 'expiresAt', operator: 'gt', value: now },
      ],
      update: { usedAt: now, usedBy: props.userId },
    });
    if (spent !== 1) {
      return false;
    }

    await props.adapter.create({
      model: 'workspaceMember',
      data: {
        workspaceId: props.invite.workspaceId,
        userId: props.userId,
        role: props.invite.role,
        createdAt: now,
      },
    });
    return true;
  }

  private async find(props: {
    adapter: DBTransactionAdapter;
    field: 'id' | 'tokenHash';
    value: string;
  }): Promise<InviteState | null> {
    const row = await props.adapter.findOne({
      model: inviteModel,
      where: [{ field: props.field, value: props.value }],
    });
    return row === null ? null : inviteStateSchema.parse(row);
  }
}
