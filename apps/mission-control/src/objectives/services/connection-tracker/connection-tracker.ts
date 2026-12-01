import type { TrackerSnapshot } from '@dash/integrations-core';

import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';

/** Reads what one connection's tracker shows, with whatever its provider needs for that: the app installation, a person's token or the keys they follow. */
export interface ConnectionTracker {
  read(target: ObjectiveSyncTarget): Promise<TrackerSnapshot>;
}
