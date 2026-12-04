import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpPullDetails } from '#lib/api/pull-details/pull-details.ts';
import { htmlSanitizer } from '#lib/server/pull-view/allowlist-html-sanitizer.ts';
import type { PullLiveState } from '#lib/pull-view/pull-view-types.ts';

const liveUnavailable =
  'GitHub’s conversation for this pull request could not be loaded.';

const liveReaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

const refusalCodes: ReadonlySet<string> = new Set([
  'PULL_REQUEST_NOT_FOUND',
  'PULL_REQUEST_FORBIDDEN',
  'PULL_REQUEST_RATE_LIMITED',
  'PULL_REQUEST_UNAVAILABLE',
]);

/** Reads a pull request's conversation live, with every body's HTML, the description's included, sanitized so hostile markup never reaches page data or the browser. Whatever goes wrong becomes a state to show, never a thrown error. */
export interface PullLiveReader {
  /** `failed` carries Mission Control's own message for a refusal, including 404, 403 and 429. */
  read(props: { fetch: typeof fetch; id: string }): Promise<PullLiveState>;
}

export class MissionControlPullLiveReader implements PullLiveReader {
  private readonly apiBaseUrl: string;

  constructor(props: z.input<typeof liveReaderPropsSchema>) {
    this.apiBaseUrl = liveReaderPropsSchema.parse(props).apiBaseUrl;
  }

  async read(props: {
    fetch: typeof fetch;
    id: string;
  }): Promise<PullLiveState> {
    try {
      const details = await new HttpPullDetails({
        baseUrl: this.apiBaseUrl,
        fetch: props.fetch,
      }).get(props.id);
      return {
        status: 'loaded',
        details: {
          ...details,
          description: {
            ...details.description,
            bodyHtml: htmlSanitizer.sanitize(details.description.bodyHtml),
          },
          comments: details.comments.map((comment) => ({
            ...comment,
            bodyHtml: htmlSanitizer.sanitize(comment.bodyHtml),
          })),
          reviews: details.reviews.map((review) => ({
            ...review,
            bodyHtml: htmlSanitizer.sanitize(review.bodyHtml),
          })),
        },
      };
    } catch (failure) {
      console.warn(
        `Mission Control did not send the pull request details: ${String(failure)}`,
      );
      return {
        status: 'failed',
        message:
          failure instanceof MissionControlError &&
          refusalCodes.has(failure.code)
            ? failure.message
            : liveUnavailable,
      };
    }
  }
}
