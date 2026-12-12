import type { ObjectiveProfile } from '#lib/api/objective-detail/objective-detail-contracts.ts';

const launchDescription = `Launch the public site with **passkey sign-in** and a docs refresh.

- Passkeys replace passwords for new accounts
- Recovery codes are hashed at rest
- Sign-in attempts are rate-limited

Raw markup stays literal: <script>alert('launch')</script> and <b>bold</b>.

[Not a link](javascript:alert(1))

The rollout is staged. First the staff, then the private beta waitlist, then everyone, with a day between stages to watch error rates and support volume before the next group is let in.

Success means the sign-in drop-off falls below the old password flow and nobody is locked out of their account without a way back in.`;

const listedDescription = `Let teammates join a project by invitation.

- Owners send invites by email
- Invites expire after seven days
- Accepting an invite adds the person to the project`;

const sixLineDescription = `Ship the invite flow.

- Send the email
- Accept the invite
- Expire old invites
- Resend an invite
- Revoke an invite`;

const sevenLineDescription = `Ship the invite flow.

- Send the email
- Accept the invite
- Expire old invites
- Resend an invite
- Revoke an invite
- Audit every invite`;

const wrappedBullets = `Every bullet below wraps.

- Owners send an invitation by email, and the message names the project, the person who sent it and the role the invited person will hold once they accept it, so nobody has to ask what they are being invited to.
- An invitation expires seven days after it was sent, and an owner can send a fresh one at any time without first having to cancel the one that went stale, so a missed email never blocks anyone.
- Accepting an invitation adds the person to the project with the role that was chosen, and the owners are told so the same day by a short notice in their feed, with a link to the new member.
- A person who is not yet signed up is taken through sign-up first and then lands on the project, so the invitation link never has to be sent a second time and nothing is lost along the way.
- Revoking an invitation removes it from the list and makes its link stop working at once, whether or not the invited person has already opened the email, and the owner sees it vanish from the project page.`;

const wrappedParagraph = `Teammates join a project by invitation, and the whole flow is meant to feel like \`one step\` for the person invited and **no extra work** for the owner who sends it, even when the project is large and the people involved sit in different time zones and different companies. Nobody should have to chase an answer, so every state change, from the first email to the final acceptance, is written to the activity feed where the whole team can read it, and a person who was invited by mistake can say so in one click and leave without any trace on the project. The same holds for the person who invited them, who sees the invitation settle one way or the other without having to ask anyone, and for an administrator who audits the whole project months later and wants to know who was let in, by whom, and when.

- Owners can send, resend and revoke an invitation from the project page, and every action is recorded in the activity feed
- Invitations expire after seven days
- Accepting one adds the person to the project`;

const nothingStored: ObjectiveProfile = { description: null, engineer: null };

const profiles = new Map<string, ObjectiveProfile>([
  [
    'PVT_launch',
    {
      description: launchDescription,
      engineer: {
        name: 'Grace Hopper',
        avatarUrl: null,
        source: 'github-assignee',
        inherited: false,
      },
    },
  ],
  [
    'E_passkeys',
    {
      description: 'Passkey sign-in for every new account.',
      engineer: {
        name: 'Ada Lovelace',
        avatarUrl: null,
        source: 'github-assignee',
        inherited: false,
      },
    },
  ],
  ['E_invites', { description: listedDescription, engineer: null }],
  ['E_exact', { description: sixLineDescription, engineer: null }],
  ['E_longlist', { description: sevenLineDescription, engineer: null }],
  ['E_bullets', { description: wrappedBullets, engineer: null }],
  ['E_wrapped', { description: wrappedParagraph, engineer: null }],
  [
    '10001',
    {
      description: 'Cut the time from sign-up to a first working project.',
      engineer: {
        name: 'Katherine Johnson',
        avatarUrl: null,
        source: 'jira-idea',
        inherited: false,
      },
    },
  ],
  [
    '10011',
    {
      description: null,
      engineer: {
        name: 'Katherine Johnson',
        avatarUrl: null,
        source: 'jira-idea',
        inherited: true,
      },
    },
  ],
]);

const unreadable = new Set(['E_billing']);

/** What `GET /objectives/:id/detail` answers for each stub objective: the Public launch description is long and holds raw markup, the Invites epic has one sentence and a three-item list that fit the six lines only once block gaps are counted, the Jira epic Guided setup shows an engineer taken from its idea, and the Billing page epic's detail read always fails, and any other objective has neither. */
export class ObjectivesDetailItems {
  static of(id: string): ObjectiveProfile {
    return profiles.get(id) ?? nothingStored;
  }

  /** The stub's answer when `url` reads one objective's detail, `null` for any other. */
  static answer(url: URL): { status: number; body: object } | null {
    const match = /^\/objectives\/(?<id>[^/]+)\/detail$/u.exec(url.pathname);
    if (match?.groups?.['id'] === undefined) return null;
    const id = decodeURIComponent(match.groups['id']);
    if (unreadable.has(id)) {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    return { status: 200, body: ObjectivesDetailItems.of(id) };
  }
}
