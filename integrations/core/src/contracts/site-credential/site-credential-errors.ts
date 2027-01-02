import { SiteNotFoundError } from '#src/errors.ts';

/** The site answered 404 when asked who a login acts as, which none of the other causes of `SiteNotFoundError` does. */
export class SiteAccountNotFoundError extends SiteNotFoundError {
  override name = 'SiteAccountNotFoundError';
}
