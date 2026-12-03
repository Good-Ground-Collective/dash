import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpPullDetails } from '#lib/api/pull-details/pull-details.ts';
import type { PullLiveState } from '#lib/pull-view/pull-view-types.ts';

const liveUnavailable =
  'GitHub’s conversation for this pull request could not be loaded.';

const liveReaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

/** Reads a pull request's conversation live. Whatever goes wrong becomes a state to show, never a thrown error. */
export class PullLiveReader {
  private readonly apiBaseUrl: string;

  constructor(props: z.input<typeof liveReaderPropsSchema>) {
    this.apiBaseUrl = liveReaderPropsSchema.parse(props).apiBaseUrl;
  }

  /** `failed` carries Mission Control's own message for a refusal, including 404, 403 and 429. */
  async read(props: {
    fetch: typeof fetch;
    id: string;
  }): Promise<PullLiveState> {
    try {
      const details = await new HttpPullDetails({
        baseUrl: this.apiBaseUrl,
        fetch: props.fetch,
      }).get(props.id);
      return { status: 'loaded', details };
    } catch (failure) {
      console.warn(
        `Mission Control did not send the pull request details: ${String(failure)}`,
      );
      return {
        status: 'failed',
        message:
          failure instanceof MissionControlError
            ? failure.message
            : liveUnavailable,
      };
    }
  }
}
