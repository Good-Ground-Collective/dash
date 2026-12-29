import { ServedReviewPicks } from '#src/review-picks/exposures/review-picks-routes/__tests__/support/served-review-picks.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const running: ServedReviewPicks[] = [];

export class ReviewPicksSetups {
  static served(
    props: {
      configured: boolean;
      perPerson: number;
      zones?: Record<string, string>;
    } = {
      configured: true,
      perPerson: 5,
    },
  ): ServedReviewPicks {
    const served = new ServedReviewPicks(props);
    running.push(served);
    return served;
  }

  /** No OpenAI key, with Ada's workspace in `zone`. */
  static unconfiguredIn(zone: string): ServedReviewPicks {
    return ReviewPicksSetups.served({
      configured: false,
      perPerson: 5,
      zones: { [foundingWorkspaceId]: zone },
    });
  }

  static async stopAll(): Promise<void> {
    await Promise.all(running.splice(0).map(async (served) => served.stop()));
  }
}
