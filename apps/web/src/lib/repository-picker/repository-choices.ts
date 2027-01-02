import type { GithubConnectStatus } from '#lib/api/github-connect/github-connect-contracts.ts';

/** A repository a picker can offer. */
export type ListedRepository = Pick<
  GithubConnectStatus['connections'][number]['repositories'][number],
  'fullName' | 'defaultBranch'
>;

/** The repositories a picker offers, named by full name. GitHub full names ignore case. */
export class RepositoryChoices {
  /**
   * Each repository of the workspace's connections once, sorted by name, leaving out archived
   * ones and those of a suspended connection.
   */
  static listed(
    connections: GithubConnectStatus['connections'],
  ): ListedRepository[] {
    const repositories = connections
      .filter(({ suspended }) => !suspended)
      .flatMap((connection) => connection.repositories)
      .filter(({ archived }) => !archived)
      .map(
        ({ fullName, defaultBranch }) =>
          [fullName.toLowerCase(), { fullName, defaultBranch }] as const,
      );
    return [...new Map(repositories).values()].toSorted((left, right) =>
      left.fullName.localeCompare(right.fullName),
    );
  }

  /**
   * The repositories with the suggested ones first, in the order suggested. A suggestion that
   * isn't among the repositories is not added.
   */
  static suggestedFirst(props: {
    repositories: readonly string[];
    suggested: readonly string[];
  }): string[] {
    const first = props.suggested
      .map((name) => RepositoryChoices.listedName({ ...props, name }))
      .filter((name) => name !== '');
    return [...new Set([...first, ...props.repositories])];
  }

  /** `name` as the repositories spell it, `''` when it isn't among them. */
  static listedName(props: {
    repositories: readonly string[];
    name: string;
  }): string {
    const wanted = props.name.toLowerCase();
    return (
      props.repositories.find((name) => name.toLowerCase() === wanted) ?? ''
    );
  }
}
