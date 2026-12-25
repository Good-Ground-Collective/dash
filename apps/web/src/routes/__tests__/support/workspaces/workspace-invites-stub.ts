import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { StubPerson } from '#support/stub-request.ts';
import {
  type StubWorkspace,
  StubWorkspaces,
} from '#support/workspaces/stub-workspaces.ts';

const tokenSchema = z.object({ token: z.string() });
const roleSchema = z.object({ role: z.enum(['owner', 'member']) });
const beginSchema = z.object({
  token: z.string(),
  name: z.string().trim().min(1),
  email: z.string().trim().toLowerCase(),
});

const invitesPath = '/api/workspaces/invites';
const enrolmentPrefix = 'invite-enrolment:';
const week = 7 * 24 * 60 * 60 * 1000;

/** The memberships an invite changes, and the workspace that manages invites. */
export interface StubMemberships {
  active(): StubWorkspace | null;
  join(workspace: StubWorkspace): void;
  activate(workspaceId: string): void;
  /** For a new person, who is in that workspace alone. */
  replaceWith(workspace: StubWorkspace): void;
}

export interface StubInviteAnswer {
  status: number;
  body: object | null;
}

type InviteCondition =
  'open' | 'expired' | 'used' | 'revoked' | 'unreachable-once' | 'unswitched';

interface StubInvite {
  id: string;
  token: string;
  role: 'owner' | 'member';
  expiresAt: string;
  condition: InviteCondition;
  /** Made through the panel, so it shows there. */
  listed: boolean;
}

/** Links that exist before a test starts, each in the state its name says. They join the second workspace. */
const seeded: readonly (readonly [string, InviteCondition])[] = [
  ['stub-invite-open', 'open'],
  ['stub-invite-expired', 'expired'],
  ['stub-invite-used', 'used'],
  ['stub-invite-revoked', 'revoked'],
  ['stub-invite-unavailable', 'unreachable-once'],
  ['stub-invite-unswitched', 'unswitched'],
];

const refusals = new Map<InviteCondition, StubInviteAnswer>([
  ['expired', { status: 410, body: { code: 'INVITE_EXPIRED' } }],
  ['used', { status: 409, body: { code: 'INVITE_USED' } }],
  ['revoked', { status: 410, body: { code: 'INVITE_REVOKED' } }],
]);

export const workspaceInvitesStubPropsSchema = z.object({
  memberships: z.custom<StubMemberships>(),
});

/**
 * Stands in for Mission Control's invites: the panel's create, list and revoke, the preview and
 * join of a link, and the sign-up a new person does with one. Tokens it makes are
 * `stub-invite-created-<n>`.
 */
export class WorkspaceInvitesStub {
  private readonly memberships: StubMemberships;
  private invites: StubInvite[] = [];
  private created = 0;
  private pending: {
    enrolment: string;
    token: string;
    person: StubPerson;
  } | null = null;

  constructor(props: z.input<typeof workspaceInvitesStubPropsSchema>) {
    this.memberships = workspaceInvitesStubPropsSchema.parse(props).memberships;
    this.reset();
  }

  reset(): void {
    this.created = 0;
    this.pending = null;
    this.invites = seeded.map(([token, condition]) => ({
      id: randomUUID(),
      token,
      role: 'member',
      expiresAt: new Date(Date.now() + week).toISOString(),
      condition,
      listed: false,
    }));
  }

  serve(asked: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): StubInviteAnswer {
    if (asked.pathname === `${invitesPath}/preview`) {
      return this.preview(asked.body);
    }
    if (!asked.signedIn) {
      return { status: 401, body: { code: 'WORKSPACE_SIGN_IN_REQUIRED' } };
    }
    if (asked.pathname === `${invitesPath}/join`) return this.join(asked.body);
    return this.manage(asked);
  }

  /** `POST /api/auth/invites/begin`, refusing `takenEmail` as an address that has an account. */
  begin(props: { body: string; takenEmail: string | null }): StubInviteAnswer {
    const { token, name, email } = beginSchema.parse(JSON.parse(props.body));
    const refused = this.refusal(token);
    if (refused !== null) return refused;
    if (email === props.takenEmail) {
      return { status: 409, body: { code: 'INVITE_EMAIL_TAKEN' } };
    }

    const enrolment = `${enrolmentPrefix}${randomUUID()}`;
    this.pending = {
      enrolment,
      token,
      person: { id: randomUUID(), name, email },
    };
    return { status: 200, body: { enrolment } };
  }

  /** Who registration options for `context` are for, a refusal, or `null` when `context` isn't an invite sign-up. */
  enrolling(context: string | null): StubPerson | StubInviteAnswer | null {
    if (context?.startsWith(enrolmentPrefix) !== true) return null;
    if (this.pending?.enrolment !== context) {
      return { status: 401, body: { code: 'PASSKEY_ENROLMENT_REJECTED' } };
    }
    return this.refusal(this.pending.token) ?? this.pending.person;
  }

  /** Spends the sign-up in progress and its invite, making the person a member. `null` when there is none. */
  complete(): StubPerson | StubInviteAnswer | null {
    if (this.pending === null) return null;
    const { token, person } = this.pending;
    this.pending = null;

    const invite = this.invites.find((each) => each.token === token);
    const refused = this.refusal(token);
    if (invite === undefined || refused !== null) return refused;

    invite.condition = 'used';
    this.memberships.replaceWith(StubWorkspaces.second(invite.role));
    return person;
  }

  private preview(body: string): StubInviteAnswer {
    const { token } = tokenSchema.parse(JSON.parse(body));
    const invite = this.invites.find((each) => each.token === token);
    if (invite?.condition === 'unreachable-once') {
      invite.condition = 'open';
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    return (
      this.refusal(token) ?? {
        status: 200,
        body: {
          workspaceName: StubWorkspaces.second().name,
          role: invite?.role,
        },
      }
    );
  }

  private join(body: string): StubInviteAnswer {
    const { token } = tokenSchema.parse(JSON.parse(body));
    const invite = this.invites.find((each) => each.token === token);
    const refused = this.refusal(token);
    if (invite === undefined || refused !== null) {
      return refused ?? { status: 404, body: { code: 'INVITE_UNKNOWN' } };
    }

    const switched = invite.condition !== 'unswitched';
    invite.condition = 'used';
    this.memberships.join(StubWorkspaces.second(invite.role));
    if (switched) this.memberships.activate(StubWorkspaces.SECOND_ID);
    return {
      status: 200,
      body: { workspaceId: StubWorkspaces.SECOND_ID, switched },
    };
  }

  private manage(asked: {
    method: string;
    pathname: string;
    body: string;
  }): StubInviteAnswer {
    const active = this.memberships.active();
    if (active === null) {
      return { status: 409, body: { code: 'NO_ACTIVE_WORKSPACE' } };
    }
    if (!active.permissions.includes('invites:manage')) {
      return { status: 403, body: { code: 'WORKSPACE_PERMISSION_DENIED' } };
    }
    if (asked.method === 'DELETE') {
      return this.revoke(asked.pathname.slice(invitesPath.length + 1));
    }
    if (asked.method === 'POST') return this.create(asked.body);

    const open = this.invites
      .filter((invite) => invite.listed && invite.condition === 'open')
      .map(({ id, role, expiresAt }) => ({ id, role, expiresAt }));
    return { status: 200, body: { invites: open } };
  }

  private create(body: string): StubInviteAnswer {
    const { role } = roleSchema.parse(JSON.parse(body));
    this.created += 1;
    const invite: StubInvite = {
      id: randomUUID(),
      token: `stub-invite-created-${this.created}`,
      role,
      expiresAt: new Date(Date.now() + week).toISOString(),
      condition: 'open',
      listed: true,
    };
    this.invites.push(invite);

    const { id, expiresAt, token } = invite;
    return { status: 201, body: { id, role, expiresAt, token } };
  }

  private revoke(id: string): StubInviteAnswer {
    const invite = this.invites.find((each) => each.id === id);
    if (invite === undefined) {
      return { status: 404, body: { code: 'INVITE_NOT_FOUND' } };
    }
    if (invite.condition === 'used') {
      return { status: 409, body: { code: 'INVITE_USED' } };
    }
    invite.condition = 'revoked';
    return { status: 204, body: null };
  }

  /** Why the link can't be used now, or `null` when it can. */
  private refusal(token: string): StubInviteAnswer | null {
    const invite = this.invites.find((each) => each.token === token);
    if (invite === undefined) {
      return { status: 404, body: { code: 'INVITE_UNKNOWN' } };
    }
    return refusals.get(invite.condition) ?? null;
  }

  static handles(pathname: string): boolean {
    return pathname === invitesPath || pathname.startsWith(`${invitesPath}/`);
  }
}
