import { z } from 'zod';

export const githubGuestParamsSchema = z.object({
  id: z.uuid().describe('The GitHub guest connection.'),
});

export const githubGuestBodySchema = z.object({
  organization: z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/u,
      'Enter the organization’s name as it appears in github.com/<name>.',
    )
    .describe(
      'The GitHub organization the token was made for, as its login: the name in `github.com/<name>`.',
    ),
  token: z
    .string()
    .trim()
    .regex(
      /^\S{8,2048}$/u,
      'Expected the token exactly as GitHub shows it, with nothing around it.',
    )
    .describe(
      'A fine-grained personal access token whose resource owner is the organization, with read-only access. Mission Control stores it encrypted and never returns it.',
    ),
});

/** What the web may know about a GitHub guest connection. The token never leaves Mission Control. */
export const githubGuestSchema = z.object({
  id: z.uuid().describe('The connection this guest access is stored as.'),
  organization: z.string().describe('The organization the token reads.'),
  viewerLogin: z
    .string()
    .describe('The GitHub account the token acts as, whose work is shown.'),
  token: z.object({
    set: z.literal(true),
    lastFour: z
      .string()
      .length(4)
      .describe('The last four characters of the token, to tell tokens apart.'),
  }),
  expiresAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe(
      'When GitHub stops accepting the token. Null if it never expires.',
    ),
  checkedAt: z.iso
    .datetime({ offset: true })
    .describe('When GitHub last accepted the token, as it was added.'),
  connectedAt: z.iso.datetime({ offset: true }),
});

export const githubGuestsSchema = z.object({
  guests: z.array(githubGuestSchema),
});

export type GithubGuest = z.infer<typeof githubGuestSchema>;
export type GithubGuestList = z.infer<typeof githubGuestsSchema>;
