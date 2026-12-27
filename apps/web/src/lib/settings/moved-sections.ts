import { redirect, type RequestHandler } from '@sveltejs/kit';

/** Where each moved Settings page now lives, so old links, e-mails and bookmarks still land. */
export const movedSections = {
  '/settings/appearance': '/settings/profile#appearance',
  '/settings/notifications': '/settings/profile#notifications',
  '/settings/passkeys': '/settings/security#passkeys',
  '/settings/recovery-codes': '/settings/security#recovery-codes',
  '/settings/github': '/settings/integrations/github',
  '/settings/jira': '/settings/integrations/jira',
  '/settings/status-mapping': '/settings/integrations/github',
} as const;

export type MovedSectionPath = keyof typeof movedSections;

/** The moves to a whole page, whose destination a query string can be added to. */
type MovedPagePath = {
  [
    Path in MovedSectionPath
  ]: (typeof movedSections)[Path] extends `${string}#${string}` ? never : Path;
}[MovedSectionPath];

/** Sends a retired Settings URL to where its content now lives. */
export class MovedSections {
  /** The page, and anchor if it has one, `from` moved to. */
  static destination(from: MovedSectionPath): string {
    return movedSections[from];
  }

  /** A GET handler that permanently redirects `from` to its new place. */
  static handler(from: MovedSectionPath): RequestHandler {
    return () => redirect(308, MovedSections.destination(from));
  }

  /**
   * As `handler`, carrying the request's query string over. A trip to GitHub that comes back
   * to the old URL still has to show its result.
   */
  static handlerKeepingQuery(from: MovedPagePath): RequestHandler {
    return ({ url }) =>
      redirect(308, `${MovedSections.destination(from)}${url.search}`);
  }
}
