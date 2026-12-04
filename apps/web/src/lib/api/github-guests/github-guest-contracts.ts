import { z } from 'zod';

/** What Mission Control says about one GitHub guest connection. The token itself never reaches the page. */
export const githubGuestSchema = z.object({
  id: z.uuid(),
  organization: z
    .string()
    .describe('The GitHub organization the token reads, as its login.'),
  viewerLogin: z
    .string()
    .describe('The GitHub account the token acts as, whose work is shown.'),
  token: z.object({
    set: z.literal(true),
    lastFour: z
      .string()
      .length(4)
      .describe('The last four characters, to tell one token from another.'),
    fineGrained: z
      .boolean()
      .describe(
        'Whether it is a fine-grained token kept from before. GitHub gives it no way to read checks, so Settings asks to replace it.',
      ),
  }),
  reviewAccess: z
    .enum(['unknown', 'granted', 'missing'])
    .describe(
      'Whether the token may post reviews. Unknown until a review is tried with it.',
    ),
  expiresAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When GitHub stops accepting the token. Null if it never does.'),
  checkedAt: z.iso
    .datetime({ offset: true })
    .describe('When GitHub last accepted the token, as it was added.'),
  connectedAt: z.iso.datetime({ offset: true }),
});

/** `GET /api/github/guests`, which removing a guest connection answers with too. */
export const githubGuestListSchema = z.object({
  guests: z.array(githubGuestSchema),
});

/** `POST /api/github/guests`: the guest connection added, and a warning about the token when it carries more than Dash needs. */
export const githubGuestAddedSchema = githubGuestSchema.extend({
  warning: z
    .string()
    .nullable()
    .describe(
      'Names the scopes beyond the ones Dash needs. Null when there are none.',
    ),
});

/** The scopes Dash needs from a guest token, which the classic token page selects when it opens. */
export const githubGuestTokenScopes = ['repo', 'read:org'] as const;

/** Where GitHub makes a classic personal access token, with the scopes Dash needs already ticked. */
export const githubClassicTokenPageUrl = `https://github.com/settings/tokens/new?scopes=${githubGuestTokenScopes.join(',')}&description=Dash`;

export type GithubGuest = z.infer<typeof githubGuestSchema>;
export type GithubGuestAdded = z.infer<typeof githubGuestAddedSchema>;
export type GithubGuestList = z.infer<typeof githubGuestListSchema>;
