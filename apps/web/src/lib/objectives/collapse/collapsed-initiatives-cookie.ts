import { z } from 'zod';
import { CollapsedInitiatives } from '#lib/objectives/collapse/collapsed-initiatives.ts';

export const collapsedInitiativesCookiePropsSchema = z.object({
  viewerId: z.string().min(1).nullish(),
});

export type CollapsedInitiativesCookieProps = z.input<
  typeof collapsedInitiativesCookiePropsSchema
>;

/** The bounds that keep the cookie small enough for a browser to store and for a request to carry. */
class CollapsedInitiativesCookieLimits {
  static readonly IDS = 100;
  static readonly ID_LENGTH = 100;
  /** Browsers drop a cookie whose name and value pass 4096 bytes, so the written `name=encoded value` stays within this, leaving room for the attributes. The decoded value is never longer, so a request's cookie is bounded by it too. */
  static readonly VALUE_LENGTH = 3800;
}

const payloadBodySchema = z.object({
  viewer: z.string(),
  ids: z
    .array(z.string().min(1).max(CollapsedInitiativesCookieLimits.ID_LENGTH))
    .max(CollapsedInitiativesCookieLimits.IDS),
});

const payloadSchema = z
  .string()
  .transform((raw, context): z.input<typeof payloadBodySchema> => {
    try {
      return JSON.parse(raw);
    } catch {
      context.addIssue({ code: 'custom', message: 'Not valid JSON' });
      return z.NEVER;
    }
  })
  .pipe(payloadBodySchema);

/** The collapsed initiatives of one viewer as a cookie, so the server can render them folded on first paint. Anything unreadable, oversized or another viewer's is everything expanded. */
export class CollapsedInitiativesCookie {
  private readonly viewer: string;

  constructor(props: CollapsedInitiativesCookieProps = {}) {
    this.viewer =
      collapsedInitiativesCookiePropsSchema.parse(props).viewerId ??
      'anonymous';
  }

  /** The ids the cookie value holds for this viewer; the value is the decoded one a request's cookies give. */
  parse(raw: string | undefined): CollapsedInitiatives {
    if (
      raw === undefined ||
      raw.length > CollapsedInitiativesCookieLimits.VALUE_LENGTH
    ) {
      return new CollapsedInitiatives();
    }
    const payload = payloadSchema.catch({ viewer: '', ids: [] }).parse(raw);
    return new CollapsedInitiatives({
      collapsed: payload.viewer === this.viewer ? payload.ids : [],
    });
  }

  /** The cookie value to store, or `null` when the set is too big to keep once the written `name=encoded value` is measured. */
  serialize(collapsed: CollapsedInitiatives): string | null {
    const body = { viewer: this.viewer, ids: collapsed.ids };
    if (!payloadBodySchema.safeParse(body).success) {
      return null;
    }
    const value = JSON.stringify(body);
    const written = `${CollapsedInitiativesCookie.NAME}=${encodeURIComponent(value)}`;
    return written.length > CollapsedInitiativesCookieLimits.VALUE_LENGTH
      ? null
      : value;
  }

  static readonly NAME = 'dash-collapsed-initiatives';

  /** Matches `ServerThemeCookieMirror.MAX_AGE_SECONDS`: browsers cap cookie lifetimes at 400 days. */
  static readonly MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
}
