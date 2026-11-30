import { ProjectsTokenRejectedError } from '@dash/integrations-core';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import type { GraphqlCall } from '#src/services/github-graphql/github-graphql.ts';
import { GithubGraphqlTransport } from '#src/services/github-graphql/github-graphql-transport.ts';

export interface ProjectsTokenGraphql {
  /** A call that sends GraphQL as the person behind `token`. A 401 rejects with `ProjectsTokenRejectedError`. */
  forToken(token: string): GraphqlCall;
}

/** GraphQL as a person, with the classic token they gave Dash for reading the Projects their personal account owns. */
export class PersonalProjectsTokenGraphql implements ProjectsTokenGraphql {
  private readonly transport: GithubGraphqlTransport;

  constructor(props: { request: GithubRequest }) {
    this.transport = new GithubGraphqlTransport({ request: props.request });
  }

  forToken(token: string): GraphqlCall {
    return async (call) => {
      try {
        return await this.transport.send({ token, ...call });
      } catch (error) {
        if (githubErrorStatusSchema.safeParse(error).data?.status === 401) {
          throw new ProjectsTokenRejectedError({
            provider: 'github',
            cause: error,
          });
        }
        throw error;
      }
    };
  }
}
