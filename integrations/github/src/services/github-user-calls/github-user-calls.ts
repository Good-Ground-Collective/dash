import { GrantRevokedError } from '@dash/integrations-core';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';

/** Calls GitHub as a person, with their GitHub App user token. */
export class GithubUserCalls {
  /** GitHub answers 401 to a user token that was revoked or has expired, which becomes `GrantRevokedError`. */
  static async call<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (githubErrorStatusSchema.safeParse(error).data?.status === 401) {
        throw new GrantRevokedError({ provider: 'github', cause: error });
      }
      throw error;
    }
  }

  static bearer(props: { accessToken: string }) {
    return { authorization: `Bearer ${props.accessToken}` };
  }
}
