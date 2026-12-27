import { z } from 'zod';

const githubKeySchema = z
  .string()
  .regex(/^github:[^/:\s]+$/)
  .transform((key) => {
    const login = key.slice('github:'.length).toLowerCase();
    return { provider: 'github' as const, key: `github:${login}`, login };
  });

const jiraKeySchema = z
  .string()
  .regex(/^jira:[^/\s]+\/[A-Za-z][A-Za-z0-9_]*$/)
  .transform((key) => {
    const [host = '', space = ''] = key.slice('jira:'.length).split('/');
    const site = host.toLowerCase();
    const spaceKey = space.toUpperCase();
    return {
      provider: 'jira' as const,
      key: `jira:${site}/${spaceKey}`,
      site,
      spaceKey,
    };
  });

const scopeKeySchema = z.union([githubKeySchema, jiraKeySchema]);

const githubIssuePathSchema = z
  .string()
  .regex(/^\/[^/]+\/[^/]+\/issues\/\d+\/?$/)
  .transform((path) => path.split('/')[1] ?? '');

const jiraIssuePathSchema = z
  .string()
  .regex(/^\/browse\/[A-Za-z][A-Za-z0-9_]*-\d+\/?$/)
  .transform((path) => path.slice('/browse/'.length).split('-')[0] ?? '');

const issueUrlSchema = z.url({ protocol: /^https$/ }).transform((url) => {
  const { hostname, pathname } = new URL(url);
  return { hostname, pathname };
});

export type TrackerScope = z.output<typeof scopeKeySchema>;

/**
 * The keys that name what one mapping covers: a GitHub organization, the owner of an issue's
 * repository, or a Jira space, the prefix of an issue key. GitHub logins and hosts ignore
 * case, so both are lowercased. A space key is upper case.
 */
export class TrackerScopes {
  static github(login: string): string {
    return `github:${login.toLowerCase()}`;
  }

  static jira(site: string, spaceKey: string): string {
    return `jira:${site.toLowerCase()}/${spaceKey.toUpperCase()}`;
  }

  /** The scope a key names, in its normal case, or null when the text is not a scope key. */
  static parse(key: string): TrackerScope | null {
    return scopeKeySchema.safeParse(key).data ?? null;
  }

  /** The scope key of a GitHub issue's address, or null for any other address. */
  static ofGithubUrl(url: string): string | null {
    const issue = issueUrlSchema.safeParse(url).data;
    if (issue?.hostname !== 'github.com') {
      return null;
    }
    const owner = githubIssuePathSchema.safeParse(issue.pathname).data;
    return owner === undefined ? null : TrackerScopes.github(owner);
  }

  /** The scope key of a Jira issue's address, or null for any other address. */
  static ofJiraUrl(url: string): string | null {
    const issue = issueUrlSchema.safeParse(url).data;
    if (issue === undefined) {
      return null;
    }
    const spaceKey = jiraIssuePathSchema.safeParse(issue.pathname).data;
    return spaceKey === undefined
      ? null
      : TrackerScopes.jira(issue.hostname, spaceKey);
  }
}
