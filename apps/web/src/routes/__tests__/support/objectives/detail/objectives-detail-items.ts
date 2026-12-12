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
