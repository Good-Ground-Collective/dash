import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { InvitePreview } from '#lib/api/workspaces/workspace-invite-contracts.ts';
import {
  type LinkInviteFlowProps,
  linkInviteFlowPropsSchema,
  type ViewerReader,
} from '#lib/auth/invite/invite-flow-props.ts';
import type {
  InviteRefusal,
  InviteStep,
  JoinedStep,
  NewPersonStep,
  OfferedInvite,
  SignedInInviteStep,
  UncheckedStep,
} from '#lib/auth/invite/invite-steps.ts';
import { PasskeyAuthError } from '#lib/auth/passkey-auth-error.ts';
import { passkeyWording } from '#lib/auth/passkey-wording.ts';

/** The longest token Mission Control accepts. */
const longestToken = 200;

const viewerUnread = 'Couldn’t check who is signed in';

/** What someone holding an invite link does with it. A `viewer` that rejects is never taken to mean nobody is signed in. */
export interface InviteFlow {
  /** Checks the token in `hash` and offers it to the signed-in person `viewer` reads, or to a new person when there is none. */
  open(props: { hash: string; viewer: ViewerReader }): Promise<InviteStep>;
  retry(
    current: UncheckedStep,
    props: { viewer: ViewerReader },
  ): Promise<InviteStep>;
  /**
   * Creates the new person's account with a passkey. Each try begins afresh, so a closed prompt can
   * be tried again. Someone who has signed in since the form was shown, as from another tab, already
   * has an account, so `viewer` is read first and they're offered the invite instead.
   */
  register(
    current: NewPersonStep,
    props: { name: string; email: string; viewer: ViewerReader },
  ): Promise<InviteStep>;
  /** Signs in someone who already has an account without leaving the page, which would lose the token. `viewer` reads who is signed in afterwards. */
  signIn(
    current: NewPersonStep,
    props: { viewer: ViewerReader },
  ): Promise<InviteStep>;
  /** Signs out someone the link wasn't meant for, keeping the invite on offer. */
  signOut(current: SignedInInviteStep): Promise<InviteStep>;
  join(current: SignedInInviteStep): Promise<InviteStep>;
  /** Switches to a workspace already joined. */
  enter(current: JoinedStep): Promise<InviteStep>;
}

const refusals: ReadonlyMap<string, InviteRefusal> = new Map([
  ['INVITE_UNKNOWN', 'unknown'],
  ['INVITE_EXPIRED', 'expired'],
  ['INVITE_USED', 'used'],
  ['INVITE_REVOKED', 'revoked'],
]);

export class LinkInviteFlow implements InviteFlow {
  private readonly auth: LinkInviteFlowProps['auth'];
  private readonly invites: LinkInviteFlowProps['invites'];
  private readonly workspaces: LinkInviteFlowProps['workspaces'];

  constructor(props: LinkInviteFlowProps) {
    const valid = linkInviteFlowPropsSchema.parse(props);
    this.auth = valid.auth;
    this.invites = valid.invites;
    this.workspaces = valid.workspaces;
  }

  async open(props: {
    hash: string;
    viewer: ViewerReader;
  }): Promise<InviteStep> {
    const token = props.hash.replace(/^#/u, '').trim();
    if (token === '' || token.length > longestToken) return { step: 'unknown' };
    return this.check({ token, viewer: props.viewer });
  }

  async retry(
    current: UncheckedStep,
    props: { viewer: ViewerReader },
  ): Promise<InviteStep> {
    return this.check({ token: current.token, viewer: props.viewer });
  }

  async register(
    current: NewPersonStep,
    props: { name: string; email: string; viewer: ViewerReader },
  ): Promise<InviteStep> {
    const account = await props.viewer().catch(() => undefined);
    if (account === undefined) {
      return { ...current, error: viewerUnread, emailTaken: false };
    }
    if (account !== null) return LinkInviteFlow.signedIn(current, account);

    try {
      const enrolment = await this.auth.acceptInvite({
        token: current.token,
        name: props.name.trim(),
        email: props.email.trim(),
      });
      const prepared = await this.auth.prepareEnrolment({ enrolment });
      await this.auth.enrol({ prepared });
      return { step: 'enrolled' };
    } catch (cause) {
      return this.unregistered(current, cause);
    }
  }

  async signIn(
    current: NewPersonStep,
    props: { viewer: ViewerReader },
  ): Promise<InviteStep> {
    const retried = { ...current, error: null, emailTaken: false };
    try {
      await this.auth.signIn({ autofill: false });
    } catch (cause) {
      if (passkeyWording.isCancellation(cause)) return retried;
      return { ...retried, error: passkeyWording.explain(cause) };
    }

    const account = await props.viewer().catch(() => undefined);
    if (account === undefined) return { ...retried, error: viewerUnread };
    if (account === null) return { ...retried, error: 'Couldn’t sign in' };
    return LinkInviteFlow.signedIn(current, account);
  }

  async signOut(current: SignedInInviteStep): Promise<InviteStep> {
    try {
      await this.auth.signOut();
    } catch {
      return { ...current, error: 'Couldn’t sign out' };
    }
    return LinkInviteFlow.newPerson(current);
  }

  async join(current: SignedInInviteStep): Promise<InviteStep> {
    try {
      const joined = await this.invites.join({ token: current.token });
      if (joined.switched) return { step: 'entered' };
      return await this.enter({
        step: 'joined',
        workspaceId: joined.workspaceId,
        workspaceName: current.workspaceName,
        error: null,
      });
    } catch (cause) {
      const refusal = LinkInviteFlow.refusalOf(cause);
      if (refusal !== null) return { step: refusal };
      if (cause instanceof MissionControlError && cause.status === 401) {
        return LinkInviteFlow.newPerson(current);
      }
      return { ...current, error: 'Couldn’t join' };
    }
  }

  async enter(current: JoinedStep): Promise<InviteStep> {
    try {
      await this.workspaces.switchTo(current.workspaceId);
      return { step: 'entered' };
    } catch {
      return { ...current, error: 'Couldn’t open the workspace' };
    }
  }

  private async check(props: {
    token: string;
    viewer: ViewerReader;
  }): Promise<InviteStep> {
    let preview: InvitePreview;
    try {
      preview = await this.invites.preview({ token: props.token });
    } catch (cause) {
      const refusal = LinkInviteFlow.refusalOf(cause);
      if (refusal !== null) return { step: refusal };
      return { step: 'unavailable', token: props.token };
    }

    const account = await props.viewer().catch(() => undefined);
    if (account === undefined) {
      return { step: 'unavailable', token: props.token };
    }
    const offered = { token: props.token, ...preview };
    return account === null
      ? LinkInviteFlow.newPerson(offered)
      : LinkInviteFlow.signedIn(offered, account);
  }

  /** Mission Control's messages for a taken email and a lapsed sign-up say to open the link again, which this page doesn't need. */
  private unregistered(current: NewPersonStep, cause: unknown): InviteStep {
    const refusal = LinkInviteFlow.refusalOf(cause);
    if (refusal !== null) return { step: refusal };

    const code = LinkInviteFlow.codeOf(cause);
    if (code === 'INVITE_EMAIL_TAKEN') {
      return {
        ...current,
        error: 'That email already has an account',
        emailTaken: true,
      };
    }
    const error =
      code === 'PASSKEY_ENROLMENT_REJECTED'
        ? 'Couldn’t register the passkey. Try again.'
        : passkeyWording.explain(cause);
    return { ...current, error, emailTaken: false };
  }

  static start(): InviteStep {
    return { step: 'checking' };
  }

  private static newPerson(offered: OfferedInvite): NewPersonStep {
    const { token, workspaceName, role } = offered;
    return {
      step: 'new-person',
      token,
      workspaceName,
      role,
      error: null,
      emailTaken: false,
    };
  }

  private static signedIn(
    offered: OfferedInvite,
    account: string,
  ): SignedInInviteStep {
    const { token, workspaceName, role } = offered;
    return {
      step: 'signed-in',
      token,
      workspaceName,
      role,
      account,
      error: null,
    };
  }

  private static codeOf(cause: unknown): string | null {
    return cause instanceof MissionControlError ||
      cause instanceof PasskeyAuthError
      ? cause.code
      : null;
  }

  private static refusalOf(cause: unknown): InviteRefusal | null {
    return refusals.get(LinkInviteFlow.codeOf(cause) ?? '') ?? null;
  }
}
