import { z } from 'zod';

export const jiraSiteParamsSchema = z.object({
  id: z.uuid().describe('The Jira site connection.'),
});

export const jiraSiteAddressSchema = z.string().min(1).max(253);

export const jiraSiteBodySchema = z.object({
  site: z
    .string()
    .trim()
    .min(1, 'Enter your Atlassian site, such as example.atlassian.net.')
    .max(300)
    .describe(
      'The Atlassian site, as a name (`example`), an address (`example.atlassian.net`) or a link copied from the browser.',
    ),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email().max(254))
    .describe('The email of the Atlassian account the token belongs to.'),
  token: z
    .string()
    .trim()
    .regex(
      /^\S{8,2048}$/u,
      'Expected the API token exactly as Atlassian shows it, with nothing around it.',
    )
    .describe(
      'An Atlassian API token. Mission Control stores it encrypted and never returns it.',
    ),
});

/** What the web may know about a Jira site. The token never leaves Mission Control. */
export const jiraSiteSchema = z.object({
  id: z.uuid().describe('The connection this site is stored as.'),
  site: z
    .string()
    .describe('The site’s address, such as example.atlassian.net.'),
  accountName: z
    .string()
    .describe('The name Atlassian shows for the account the token acts as.'),
  token: z.object({
    set: z.literal(true),
    lastFour: z
      .string()
      .length(4)
      .describe('The last four characters of the token, to tell tokens apart.'),
  }),
  checkedAt: z.iso
    .datetime({ offset: true })
    .describe('When Atlassian last accepted the credentials.'),
  connectedAt: z.iso.datetime({ offset: true }),
});

export const jiraSitesSchema = z.object({
  sites: z.array(jiraSiteSchema),
});

export type JiraSite = z.infer<typeof jiraSiteSchema>;
export type JiraSiteList = z.infer<typeof jiraSitesSchema>;
