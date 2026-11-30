import type { ReadRepositoryPage } from '#src/services/github-graphql/github-graphql.ts';

const repositoryPageSize = 100;
export const maxRepositoryPages = 10;

export interface ActiveRepository {
  fullName: string;
  pushedAt: string;
}

export interface ActiveRepositories {
  repositories: ActiveRepository[];
  truncated: boolean;
}

/**
 * The repositories of an installation pushed to since a moment, read from the installation's
 * repository list, which GitHub returns in no useful order, so every page is read. Reading
 * stops at `maxRepositoryPages` pages, 1,000 repositories; an installation with more
 * reads as truncated. Archived repositories and repositories never pushed to are left out.
 */
export class GithubActiveRepositories {
  private readonly readPage: ReadRepositoryPage;

  constructor(props: { readPage: ReadRepositoryPage }) {
    this.readPage = props.readPage;
  }

  async read(props: { activeSince: string }): Promise<ActiveRepositories> {
    const activeSince = new Date(props.activeSince).getTime();
    const repositories: ActiveRepository[] = [];
    let listed = 0;
    let totalCount = 0;

    for (let page = 1; page <= maxRepositoryPages; page += 1) {
      const parsed = await this.readPage(page);
      listed += parsed.repositories.length;
      totalCount = parsed.totalCount;
      for (const { fullName, archived, pushedAt } of parsed.repositories) {
        if (
          !archived &&
          pushedAt !== null &&
          new Date(pushedAt).getTime() >= activeSince
        ) {
          repositories.push({ fullName, pushedAt });
        }
      }
      if (
        parsed.repositories.length < repositoryPageSize ||
        listed >= totalCount
      ) {
        return { repositories, truncated: false };
      }
    }

    return { repositories, truncated: listed < totalCount };
  }
}
