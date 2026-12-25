import { z } from 'zod';
import type { RecoveryStub } from '#support/recovery-stub.ts';
import type { SetupStub } from '#support/setup-stub.ts';
import type { StubPerson, StubReply } from '#support/stub-request.ts';
import type { WorkspaceInvitesStub } from '#support/workspaces/workspace-invites-stub.ts';

export const enrolmentsStubPropsSchema = z.object({
  setup: z.custom<Pick<SetupStub, 'pending'>>(),
  recovery: z.custom<Pick<RecoveryStub, 'prepare' | 'complete'>>(),
  invites:
    z.custom<Pick<WorkspaceInvitesStub, 'begin' | 'enrolling' | 'complete'>>(),
  account: z
    .custom<() => StubPerson | null>()
    .describe('The account the stub holds, or `null` before anyone has one.'),
});

export type EnrolmentsStubProps = z.input<typeof enrolmentsStubPropsSchema>;

/** What a finished sign-up without a session changes besides adding the passkey. */
export interface CompletedEnrolment {
  person: StubPerson;
  /** A recovery ends every other session. */
  endsSessions: boolean;
  /** A new account hasn't saved recovery codes. */
  needsRecoveryCodes: boolean;
}

const rejected: StubReply = {
  status: 401,
  body: {
    code: 'PASSKEY_ENROLMENT_REJECTED',
    message: 'PASSKEY_ENROLMENT_REJECTED',
  },
};

/** The ways to register a passkey without a session: setup, a recovery and an invite. */
export class EnrolmentsStub {
  private readonly props: EnrolmentsStubProps;

  constructor(props: EnrolmentsStubProps) {
    this.props = enrolmentsStubPropsSchema.parse(props);
  }

  /** `POST /api/auth/invites/begin`, refusing the account's email as taken. */
  beginInvite(body: string): StubReply {
    const takenEmail = this.props.account()?.email ?? null;
    return this.props.invites.begin({ body, takenEmail });
  }

  /** Who the passkey being registered is for. `context` names an enrolment when there is no session. */
  personFor(asked: {
    session: string | null;
    context: string | null;
  }): StubPerson | StubReply {
    const { invites, recovery, setup, account } = this.props;
    if (asked.session !== null) return account() ?? rejected;

    const invited = invites.enrolling(asked.context);
    if (invited !== null) return invited;

    const recovering = recovery.prepare(asked.context);
    if (recovering === 'rejected') return rejected;
    return (recovering === 'ready' ? account() : setup.pending) ?? rejected;
  }

  /** Spends the enrolment in progress, or answers why it can't be. */
  complete(): CompletedEnrolment | StubReply {
    const { invites, recovery, setup, account } = this.props;
    const invited = invites.complete();
    if (invited !== null) {
      return 'status' in invited
        ? invited
        : { person: invited, endsSessions: false, needsRecoveryCodes: true };
    }

    const recovering = recovery.complete();
    const person = recovering === 'spent' ? account() : setup.pending;
    if (recovering === 'rejected' || person === null) return rejected;
    return {
      person,
      endsSessions: recovering === 'spent',
      needsRecoveryCodes: setup.pending !== null,
    };
  }
}
