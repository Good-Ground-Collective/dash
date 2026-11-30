import { redirect, type RequestHandler } from '@sveltejs/kit';

/** Where each Settings page that became a section now lives, so old links, e-mails and bookmarks still land. */
export const movedSections = {
  '/settings/appearance': '/settings/profile#appearance',
  '/settings/notifications': '/settings/profile#notifications',
  '/settings/passkeys': '/settings/security#passkeys',
  '/settings/recovery-codes': '/settings/security#recovery-codes',
} as const;

export type MovedSectionPath = keyof typeof movedSections;

/** Sends a retired Settings URL to the page and anchor that holds its section. */
export class MovedSections {
  /** The page and anchor `from` moved to. */
  static destination(from: MovedSectionPath): string {
    return movedSections[from];
  }

  /** A GET handler that permanently redirects `from` to its new place. */
  static handler(from: MovedSectionPath): RequestHandler {
    return () => redirect(308, MovedSections.destination(from));
  }
}
