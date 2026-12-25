import {
  type AuthContext,
  type BetterAuthPlugin,
  type DBTransactionAdapter,
  getCurrentAdapter,
} from 'better-auth';
import { createAuthEndpoint } from 'better-auth/api';
import { generateRandomString } from 'better-auth/crypto';
import { z } from 'zod';

import { PasskeyEnrolmentRejectedError } from '#src/auth/errors.ts';
import type {
  PasskeyEnrolmentSource,
  PasskeyEnrolmentUser,
} from '#src/auth/services/passkeys/passkeys.ts';
import { tokenDigest } from '#src/platform/services/token-digest/token-digest.ts';
import {
  type InviteBegin,
  inviteBeginSchema,
  type InviteGrant,
  inviteGrantSchema,
  type InviteState,
} from '#src/workspaces/contracts/workspace-invite.ts';
import { InviteStanding } from '#src/workspaces/definitions/invite-standing/invite-standing.ts';
import {
  InviteEmailTakenError,
  InviteUnknownError,
} from '#src/workspaces/errors.ts';
import {
  AdapterInviteRepository,
  type EnrolmentInviteRepository,
} from '#src/workspaces/repositories/workspace-invites/adapter-invite-repository.ts';

const enrolmentPrefix = 'invite-enrolment:';
const enrolmentLifetimeMilliseconds = 10 * 60 * 1000;

/** Postgres's unique_violation on a person's email, as node-postgres reports it under Drizzle's query error. */
const emailTakenSchema = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint: z.literal('user_email_unique'),
  }),
});

export interface InviteEnrolment extends PasskeyEnrolmentSource {
  /** Serves `POST /invites/begin`. */
  readonly plugin: BetterAuthPlugin;
}

/**
 * How someone without an account signs up: through an invite link. Beginning trades the link's token,
 * a name and an email for a short-lived enrolment, which the passkey registration then spends: in one
 * transaction it creates the person, spends the invite, makes them a member with its role and stores
 * the passkey and session. Every step refuses a link that can no longer be used, and an email that
 * already has an account, whose owner signs in and joins instead. Only a holder of an open link can
 * learn that an email is taken.
 */
export class LinkInviteEnrolment implements InviteEnrolment {
  readonly plugin: BetterAuthPlugin;
  private readonly invites: EnrolmentInviteRepository =
    new AdapterInviteRepository();

  constructor() {
    this.plugin = {
      id: 'invite',
      schema: this.invites.schema,
      endpoints: {
        beginInvite: createAuthEndpoint(
          '/invites/begin',
          { method: 'POST', body: inviteBeginSchema },
          async (context) =>
            context.json(
              await this.begin({
                context: context.context,
                input: context.body,
              }),
            ),
        ),
      },
    };
  }

  async resolve(props: {
    context: AuthContext;
    enrolment: string;
  }): Promise<PasskeyEnrolmentUser | null> {
    if (!props.enrolment.startsWith(enrolmentPrefix)) {
      return null;
    }

    const found = await props.context.internalAdapter.findVerificationValue(
      props.enrolment,
    );
    if (found === null || new Date(found.expiresAt).getTime() <= Date.now()) {
      throw this.spent();
    }

    const grant = this.parseGrant(found.value);
    const adapter = props.context.adapter;
    this.redeemable({
      invite: await this.invites.findById({ adapter, id: grant.inviteId }),
    });
    await this.assertEmailFree({ adapter, email: grant.email });
    return {
      id: crypto.randomUUID(),
      name: grant.email,
      displayName: grant.name,
    };
  }

  async complete(props: {
    context: AuthContext;
    enrolment: string;
  }): Promise<string | null> {
    if (!props.enrolment.startsWith(enrolmentPrefix)) {
      return null;
    }

    const consumed =
      await props.context.internalAdapter.consumeVerificationValue(
        props.enrolment,
      );
    if (consumed === null) {
      throw this.spent();
    }

    const grant = this.parseGrant(consumed.value);
    const adapter = await getCurrentAdapter(props.context.adapter);
    const invite = this.redeemable({
      invite: await this.invites.findById({ adapter, id: grant.inviteId }),
    });
    await this.assertEmailFree({ adapter, email: grant.email });

    const userId = await this.createPerson({ context: props.context, grant });
    if (!(await this.invites.redeem({ adapter, invite, userId }))) {
      const now = await this.invites.findById({ adapter, id: invite.id });
      throw InviteStanding.refusalOf(now) ?? new InviteUnknownError();
    }
    return userId;
  }

  private async begin(props: {
    context: AuthContext;
    input: InviteBegin;
  }): Promise<{ enrolment: string }> {
    const input = inviteBeginSchema.parse(props.input);
    const adapter = props.context.adapter;
    const invite = this.redeemable({
      invite: await this.invites.findByTokenHash({
        adapter,
        tokenHash: tokenDigest.of(input.token),
      }),
    });
    await this.assertEmailFree({ adapter, email: input.email });

    const grant: InviteGrant = {
      inviteId: invite.id,
      name: input.name,
      email: input.email,
    };
    const enrolment = `${enrolmentPrefix}${generateRandomString(32)}`;
    await props.context.internalAdapter.createVerificationValue({
      identifier: enrolment,
      value: JSON.stringify(grant),
      expiresAt: new Date(Date.now() + enrolmentLifetimeMilliseconds),
    });
    return { enrolment };
  }

  private redeemable(props: { invite: InviteState | null }): InviteState {
    const refusal = InviteStanding.refusalOf(props.invite);
    if (props.invite === null || refusal !== null) {
      throw refusal ?? new InviteUnknownError();
    }
    return props.invite;
  }

  private async assertEmailFree(props: {
    adapter: DBTransactionAdapter;
    email: string;
  }): Promise<void> {
    const people = await props.adapter.count({
      model: 'user',
      where: [{ field: 'email', value: props.email }],
    });
    if (people > 0) {
      throw new InviteEmailTakenError();
    }
  }

  /** Creates the account. Someone else taking the email since it was checked is refused the same way. */
  private async createPerson(props: {
    context: AuthContext;
    grant: InviteGrant;
  }): Promise<string> {
    try {
      const person = await props.context.internalAdapter.createUser(
        {
          name: props.grant.name,
          email: props.grant.email,
          emailVerified: false,
        },
        { method: 'invite' },
      );
      return person.id;
    } catch (cause) {
      if (emailTakenSchema.safeParse(cause).success) {
        throw new InviteEmailTakenError();
      }
      throw cause;
    }
  }

  private parseGrant(value: string): InviteGrant {
    return inviteGrantSchema.parse(JSON.parse(value));
  }

  private spent(): PasskeyEnrolmentRejectedError {
    return new PasskeyEnrolmentRejectedError({
      reason: 'this sign-up expired or was already used. Open the link again.',
    });
  }
}
