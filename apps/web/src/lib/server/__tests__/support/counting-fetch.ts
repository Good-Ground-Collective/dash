export const confirmedCodes = { confirmed: true, remaining: 10 };

export const emptyGithubFeed = {
  connections: [],
  reviewRequests: [],
  myPullRequests: [],
  recentMerges: [],
  releases: [],
  failedRuns: [],
  defaultBranches: [],
  assignedIssues: [],
};

/** Answers the session lookup with `response`, the recovery code status with `recoveryCodes` and the open Needs you items with `needsYou` and the GitHub feed with `githubFeed`. */
export class CountingFetch {
  calls = 0;
  readonly paths: string[] = [];
  private readonly response: () => Response;
  private readonly recoveryCodes: () => Response;
  private readonly needsYou: () => Response;
  private readonly githubFeed: () => Response;

  constructor(props: {
    response: () => Response;
    recoveryCodes?: () => Response;
    needsYou?: () => Response;
    githubFeed?: () => Response;
  }) {
    this.response = props.response;
    this.recoveryCodes =
      props.recoveryCodes ?? (() => Response.json(confirmedCodes));
    this.needsYou = props.needsYou ?? (() => Response.json({ items: [] }));
    this.githubFeed =
      props.githubFeed ?? (() => Response.json(emptyGithubFeed));
  }

  readonly fetch: typeof fetch = async (input) => {
    this.calls += 1;
    const { pathname } = new URL(String(input));
    this.paths.push(pathname);
    if (pathname === '/api/auth/recovery-codes/status') {
      return this.recoveryCodes();
    }
    if (pathname === '/api/needs-you') return this.needsYou();
    if (pathname === '/integrations/github/feed') return this.githubFeed();
    return this.response();
  };
}
