import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type {
  InvitePreview,
  JoinedWorkspace,
} from '#lib/api/workspaces/workspace-invite-contracts.ts';
import type { WorkspaceInvites } from '#lib/api/workspaces/workspace-invites.ts';
import type { Workspaces } from '#lib/api/workspaces/workspaces.ts';
import { LinkInviteFlow } from '#lib/auth/invite/invite-flow.ts';
import type { LinkInviteFlowProps } from '#lib/auth/invite/invite-flow-props.ts';
import type {
  NewPersonStep,
  SignedInInviteStep,
} from '#lib/auth/invite/invite-steps.ts';
import type { PreparedEnrolment } from '#lib/auth/passkey-auth.ts';
import { PasskeyAuthError } from '#lib/auth/passkey-auth-error.ts';

export const offered = {
  token: 'made-up-token',
  workspaceName: 'Engines',
  role: 'member',
} as const;

export const newPersonStep: NewPersonStep = {
  step: 'new-person',
  ...offered,
  error: null,
  emailTaken: false,
};

export const signedInStep: SignedInInviteStep = {
  step: 'signed-in',
  ...offered,
  account: 'ada@example.com',
  error: null,
};

type InviteAuthAsk = 'begin' | 'prepare' | 'enrol' | 'signIn' | 'signOut';

/** Mission Control's refusals of a link, with the step each leads to. */
export const refusals = [
  [404, 'INVITE_UNKNOWN', 'unknown'],
  [410, 'INVITE_EXPIRED', 'expired'],
  [409, 'INVITE_USED', 'used'],
  [410, 'INVITE_REVOKED', 'revoked'],
] as const;

/** Who the page reads as signed in. */
export class Viewer {
  static async nobody(): Promise<string | null> {
    return null;
  }

  static async ada(): Promise<string | null> {
    return 'ada@example.com';
  }

  static unreadable(): Promise<string | null> {
    return Promise.reject(new TypeError('offline'));
  }
}

/** Records what the flow asked of passkeys, and fails the step named in `failing`. */
class FakeInviteAuth implements Pick<
  LinkInviteFlowProps['auth'],
  'acceptInvite' | 'prepareEnrolment' | 'enrol' | 'signIn' | 'signOut'
> {
  readonly calls: { at: InviteAuthAsk }[] = [];
  failing: { at: InviteAuthAsk; with: Error } | null = null;

  async acceptInvite(props: {
    token: string;
    name: string;
    email: string;
  }): Promise<string> {
    this.record('begin', props);
    return 'enrolment';
  }

  async prepareEnrolment(props: {
    enrolment: string;
  }): Promise<PreparedEnrolment> {
    this.record('prepare', props);
    return {
      account: 'grace@example.com',
      options: {
        challenge: 'c',
        rp: { name: 'Dash' },
        user: { id: 'u', name: 'grace@example.com', displayName: 'Grace' },
        pubKeyCredParams: [],
      },
    };
  }

  async enrol(): Promise<void> {
    this.record('enrol', {});
  }

  async signIn(props: { autofill: boolean }): Promise<void> {
    this.record('signIn', props);
  }

  async signOut(): Promise<void> {
    this.record('signOut', {});
  }

  private record(
    at: InviteAuthAsk,
    props: {
      token?: string;
      name?: string;
      email?: string;
      enrolment?: string;
      autofill?: boolean;
    },
  ): void {
    this.calls.push({ at, ...props });
    if (this.failing?.at === at) throw this.failing.with;
  }
}

class FakeRedemption implements Pick<WorkspaceInvites, 'preview' | 'join'> {
  readonly previewed: string[] = [];
  readonly joined: string[] = [];
  previewFails: Error | null = null;
  joinFails: Error | null = null;
  switched = true;

  async preview(props: { token: string }): Promise<InvitePreview> {
    this.previewed.push(props.token);
    if (this.previewFails !== null) throw this.previewFails;
    return { workspaceName: offered.workspaceName, role: offered.role };
  }

  async join(props: { token: string }): Promise<JoinedWorkspace> {
    this.joined.push(props.token);
    if (this.joinFails !== null) throw this.joinFails;
    return { workspaceId: 'w2', switched: this.switched };
  }
}

class FakeSwitcher implements Pick<Workspaces, 'switchTo'> {
  readonly switches: string[] = [];
  fails = false;

  async switchTo(workspaceId: string): Promise<void> {
    this.switches.push(workspaceId);
    if (this.fails) throw InviteHarness.refused(503, 'UNAVAILABLE');
  }
}

export class InviteHarness {
  readonly auth = new FakeInviteAuth();
  readonly invites = new FakeRedemption();
  readonly workspaces = new FakeSwitcher();
  readonly flow = new LinkInviteFlow({
    auth: this.auth,
    invites: this.invites,
    workspaces: this.workspaces,
  });

  static refused(status: number, code: string): MissionControlError {
    return new MissionControlError({ path: 'invites', status, code });
  }

  static passkeyFailure(code: string): PasskeyAuthError {
    return new PasskeyAuthError({ code, status: 0 });
  }
}
