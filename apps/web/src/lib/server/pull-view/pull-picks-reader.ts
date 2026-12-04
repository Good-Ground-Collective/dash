import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { HttpReviewPicks } from '#lib/api/review-picks/review-picks.ts';
import type { PullPicksState } from '#lib/pull-view/pull-view-types.ts';

const picksUnavailable =
  'The lines picked for this pull request could not be loaded.';

const picksReaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

/** Reads the lines picked for a pull request. Whatever goes wrong becomes a state to show, never a thrown error. */
export interface PullPicksReader {
  read(props: { fetch: typeof fetch; id: string }): Promise<PullPicksState>;
}

export class MissionControlPullPicksReader implements PullPicksReader {
  private readonly apiBaseUrl: string;

  constructor(props: z.input<typeof picksReaderPropsSchema>) {
    this.apiBaseUrl = picksReaderPropsSchema.parse(props).apiBaseUrl;
  }

  async read(props: {
    fetch: typeof fetch;
    id: string;
  }): Promise<PullPicksState> {
    try {
      const report = await new HttpReviewPicks({
        baseUrl: this.apiBaseUrl,
        fetch: props.fetch,
      }).read(props.id);
      return { status: 'loaded', report };
    } catch (failure) {
      console.warn(
        `Mission Control did not send the picked lines: ${String(failure)}`,
      );
      return { status: 'failed', message: picksUnavailable };
    }
  }
}
