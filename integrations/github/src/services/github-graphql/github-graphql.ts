import { createAppAuth } from '@octokit/auth-app';
import { z } from 'zod';

import type {
  GithubGraphqlData,
  GithubGraphqlVariables,
} from '#src/contracts/github-activity-response.ts';
import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import type { GithubNestedTolerance } from '#src/services/github-graphql/github-nested-tolerance.ts';
import { GithubGraphqlTransport } from '#src/services/github-graphql/github-graphql-transport.ts';

/** One GraphQL request. Errors whose `type` is in `tolerate`, such as a missing repository, leave the rest of the data usable, as do those `tolerateNested` accepts at their depth. */
export type GraphqlCall = (call: {
  query: string;
  variables: GithubGraphqlVariables;
  tolerate?: ReadonlySet<string>;
  tolerateNested?: GithubNestedTolerance;
}) => Promise<GithubGraphqlData>;

export interface GithubGraphql {
  /** Mints an installation token and answers with a call that sends GraphQL under it. */
  forInstallation(installationId: string): Promise<GraphqlCall>;
}

const appGithubGraphqlPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

/** GraphQL as the App's installation, so every read is limited to what the account granted the App. */
export class AppGithubGraphql implements GithubGraphql {
  private readonly transport: GithubGraphqlTransport;
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(props: z.input<typeof appGithubGraphqlPropsSchema>) {
    const { appId, privateKey, request } =
      appGithubGraphqlPropsSchema.parse(props);
    this.transport = new GithubGraphqlTransport({ request });
    this.auth = createAppAuth({ appId, privateKey, request });
  }

  async forInstallation(installationId: string): Promise<GraphqlCall> {
    const { token } = await this.auth({
      type: 'installation',
      installationId,
    });
    return async (call) => this.transport.send({ token, ...call });
  }
}
