import type { Installation } from '@dash/integrations-core';

/** A repository as a test has an installation list it. */
export interface ListedFixtureRepository {
  fullName: string;
  archived?: boolean;
  defaultBranch?: string;
}

/** GitHub installations of the `acme` organization, as a connection stores one. */
export class InstallationFixtures {
  /** An installation listing `repositories`: not suspended, and each unarchived with the default branch `main`, unless said otherwise. */
  static of(props: {
    installationId: string;
    repositories: ListedFixtureRepository[];
    suspended?: boolean;
  }): Installation {
    return {
      provider: 'github',
      externalId: props.installationId,
      url: 'https://github.com/settings/installations/1',
      account: {
        provider: 'github',
        externalId: props.installationId,
        url: 'https://github.com/acme',
        login: 'acme',
        kind: 'organization',
      },
      repositorySelection: 'all',
      suspended: props.suspended ?? false,
      repositories: props.repositories.map((repository) => ({
        provider: 'github',
        externalId: repository.fullName,
        url: `https://github.com/${repository.fullName}`,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch ?? 'main',
        archived: repository.archived ?? false,
      })),
    };
  }
}
