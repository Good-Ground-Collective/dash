import type { WorkspaceRole } from '#lib/api/workspaces/workspace-invite-contracts.ts';

const hour = 60 * 60 * 1000;
const day = 24 * hour;

const roleLabels = {
  owner: 'Owner',
  member: 'Member',
} as const satisfies Record<WorkspaceRole, string>;

export interface InviteWording {
  role(role: WorkspaceRole): string;
  /** Whole days left, or whole hours in the last day. */
  expiry(expiresAt: string, now: Date): string;
  /** The link that redeems `token`. The token sits in the fragment, which browsers never send. */
  link(props: { origin: string; token: string }): string;
}

export class EnglishInviteWording implements InviteWording {
  role(role: WorkspaceRole): string {
    return roleLabels[role];
  }

  expiry(expiresAt: string, now: Date): string {
    const left = Date.parse(expiresAt) - now.getTime();
    if (left <= 0) return 'Expired';
    if (left < hour) return 'Expires in under an hour';

    const [count, unit] =
      left < day
        ? [Math.floor(left / hour), 'hour']
        : [Math.floor(left / day), 'day'];
    return `Expires in ${count} ${unit}${count === 1 ? '' : 's'}`;
  }

  link(props: { origin: string; token: string }): string {
    return `${props.origin}/invite#${props.token}`;
  }
}

export const inviteWording: InviteWording = new EnglishInviteWording();
