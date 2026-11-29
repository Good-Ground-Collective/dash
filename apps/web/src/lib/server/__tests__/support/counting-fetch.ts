export const confirmedCodes = { confirmed: true, remaining: 10 };

/** Answers the session lookup with `response`, the recovery code status with `recoveryCodes` and the open Needs you items with `needsYou`. */
export class CountingFetch {
  calls = 0;
  readonly paths: string[] = [];
  private readonly response: () => Response;
  private readonly recoveryCodes: () => Response;
  private readonly needsYou: () => Response;

  constructor(props: {
    response: () => Response;
    recoveryCodes?: () => Response;
    needsYou?: () => Response;
  }) {
    this.response = props.response;
    this.recoveryCodes =
      props.recoveryCodes ?? (() => Response.json(confirmedCodes));
    this.needsYou = props.needsYou ?? (() => Response.json({ items: [] }));
  }

  readonly fetch: typeof fetch = async (input) => {
    this.calls += 1;
    const { pathname } = new URL(String(input));
    this.paths.push(pathname);
    if (pathname === '/api/auth/recovery-codes/status') {
      return this.recoveryCodes();
    }
    if (pathname === '/api/needs-you') return this.needsYou();
    return this.response();
  };
}
