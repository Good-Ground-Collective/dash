import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ObjectiveDetailCapture } from '#support/visual/objective-detail-capture.ts';
import { ObjectiveMissionCapture } from '#support/visual/objective-mission-capture.ts';
import { ObjectiveSyncCapture } from '#support/visual/objectives/sync/objective-sync-capture.ts';
import { ObjectiveOverviewCapture } from '#support/visual/objectives/overview/objective-overview-capture.ts';

/** Every capture of an objective's page. */
export class ObjectiveCaptures {
  static async capture(props: CaptureProps): Promise<void> {
    await ObjectiveDetailCapture.capture(props);
    await ObjectiveMissionCapture.capture(props);
    await ObjectiveOverviewCapture.capture(props);
    await ObjectiveSyncCapture.capture(props);
  }
}
