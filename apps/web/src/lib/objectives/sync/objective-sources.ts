const labels = new Map([
  ['github', 'GitHub'],
  ['jira', 'Jira'],
]);

/** The trackers an objective can come from, named as link-out copy names them. */
export class ObjectiveSources {
  /** “GitHub” for `github`. A provider Dash has no name for reads as the provider itself, capitalised. */
  static label(provider: string): string {
    const known = labels.get(provider);
    if (known !== undefined) return known;
    return provider.charAt(0).toUpperCase() + provider.slice(1);
  }

  /** What a connection is called on the page: the Jira site it reads, otherwise its account login. */
  static connectionName(connection: {
    accountLogin: string;
    site: string | null;
  }): string {
    return connection.site ?? connection.accountLogin;
  }

  /** What marks a row as coming from the provider: its name, or null for GitHub, the tracker every row came from before others joined. */
  static chip(provider: string): string | null {
    return provider === 'github' ? null : ObjectiveSources.label(provider);
  }
}
