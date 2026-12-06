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

  /** The link-out copy for opening an objective on its tracker: “Open on GitHub”, “Open in Jira”. */
  static linkOut(provider: string): string {
    const preposition = provider === 'github' ? 'on' : 'in';
    return `Open ${preposition} ${ObjectiveSources.label(provider)}`;
  }

  /** Whether the tracker marks an epic by labelling an issue, so a Project with no epics should tell people to label one. */
  static labelsEpics(provider: string): boolean {
    return provider === 'github';
  }

  /** What a connection is called on the page: the Jira site it reads, otherwise its account login. */
  static connectionName(connection: {
    accountLogin: string;
    site: string | null;
  }): string {
    return connection.site ?? connection.accountLogin;
  }
}
