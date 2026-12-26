export const confirmedCodes = { confirmed: true, remaining: 10 };
export const unconfirmedCodes = { confirmed: false, remaining: 0 };

/** Answers the session lookup with `response`, the recovery code status with `recoveryCodes`, the workspaces with `workspaces` and the open Needs you items with `needsYou`. */
export class CountingFetch {
  calls = 0;
  readonly paths: string[] = [];
  private readonly response: () => Response;
  private readonly recoveryCodes: () => Response;
  private readonly needsYou: () => Response;
  private readonly workspaces: () => Response;

  constructor(props: {
    response: () => Response;
    recoveryCodes?: () => Response;
    needsYou?: () => Response;
    workspaces?: () => Response;
  }) {
    this.response = props.response;
    this.recoveryCodes =
      props.recoveryCodes ?? (() => Response.json(confirmedCodes));
    this.needsYou = props.needsYou ?? (() => Response.json({ items: [] }));
    this.workspaces =
      props.workspaces ??
      (() => Response.json({ workspaces: [], activeWorkspaceId: null }));
  }

  readonly fetch: typeof fetch = async (input) => {
    this.calls += 1;
    const { pathname } = new URL(String(input));
    this.paths.push(pathname);
    if (pathname === '/api/auth/recovery-codes/status') {
      return this.recoveryCodes();
    }
    if (pathname === '/api/needs-you') return this.needsYou();
    if (pathname === '/api/workspaces/mine') return this.workspaces();
    return this.response();
  };
}
