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
  }),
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

/** Where GitHub makes a fine-grained personal access token. */
export const githubFineGrainedTokenPageUrl =
  'https://github.com/settings/personal-access-tokens/new';

export type GithubGuest = z.infer<typeof githubGuestSchema>;
export type GithubGuestList = z.infer<typeof githubGuestListSchema>;
