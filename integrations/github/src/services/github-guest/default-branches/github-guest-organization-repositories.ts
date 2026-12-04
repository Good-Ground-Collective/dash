import type {
  ActivityRepository,
  GuestActivityQuery,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubGuestOrganizationRepositoriesSchema } from '#src/contracts/github-guest/github-guest-response.ts';
import { githubHasNextPageSchema } from '#src/contracts/github-guest/github-response-headers.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';

const repositoriesPageSize = 100;
const repositoriesPageCap = 5;

const githubGuestOrganizationRepositoriesPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
});

/** The repositories an organization lists to a token, and whether that is all of them. `refused` is true when GitHub would not list them to the token, at all or part way, as opposed to the list running longer than the pages read. */
export interface OrganizationRepositoryList {
  repositories: ActivityRepository[];
  complete: boolean;
  refused: boolean;
}

/** Lists an organization's repositories with a person's own token. */
export interface GuestOrganizationRepositories {
  list(props: {
    query: GuestActivityQuery;
  }): Promise<OrganizationRepositoryList>;
}

/**
 * Lists the organization's repositories, most recently pushed to first, a page of
 * {@link repositoriesPageSize} at a time and at most {@link repositoriesPageCap} pages, each
 * read conditionally. The list is `complete` only when GitHub names no further page; a refusal
 * ends the list there and leaves it incomplete.
 */
export class GithubGuestOrganizationRepositories implements GuestOrganizationRepositories {
  private readonly reads: GithubConditionalReads;

  constructor(
    props: z.input<typeof githubGuestOrganizationRepositoriesPropsSchema>,
  ) {
    this.reads =
      githubGuestOrganizationRepositoriesPropsSchema.parse(props).reads;
  }

  async list(props: {
    query: GuestActivityQuery;
  }): Promise<OrganizationRepositoryList> {
    const repositories: ActivityRepository[] = [];
    for (let page = 1; page <= repositoriesPageCap; page += 1) {
      const read = await this.reads.getOrRefusal({
        scope: props.query.connectionId,
        route: 'GET /orgs/{org}/repos',
        parameters: {
          org: props.query.organization,
          type: 'all',
          sort: 'pushed',
          direction: 'desc',
          per_page: repositoriesPageSize,
          page,
        },
        token: props.query.token,
        schema: githubGuestOrganizationRepositoriesSchema,
      });
      if (read.outcome !== 'read') {
        return { repositories, complete: false, refused: true };
      }
      repositories.push(...read.data);
      const more =
        githubHasNextPageSchema.safeParse(read.headers['link']).data ?? false;
      if (!more) {
        return { repositories, complete: true, refused: false };
      }
    }
    return { repositories, complete: false, refused: false };
  }
}
