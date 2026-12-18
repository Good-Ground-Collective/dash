import { z } from 'zod';

import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { MissionScopeRecord } from '#src/services/mission-scope/mission-scope-record.js';
import type { MissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';

const sessionMissionPropsSchema = z.object({
  store: z.custom<MissionScopeStore>(),
  log: z.custom<HookLog>(),
});

export type SessionMissionProps = z.input<typeof sessionMissionPropsSchema>;

/** Finds the mission a session runs, with one way to treat a record that cannot be read: log it and carry on as if there were none. */
export class SessionMission {
  private readonly store: MissionScopeStore;
  private readonly log: HookLog;

  constructor(props: SessionMissionProps) {
    const valid = sessionMissionPropsSchema.parse(props);

    this.store = valid.store;
    this.log = valid.log;
  }

  /** The session's mission record, or `undefined` when there is none or it is unreadable; an unreadable one is logged under `event`. */
  async current(props: {
    sessionId: string;
    event: string;
  }): Promise<MissionScopeRecord | undefined> {
    const found = await this.store.lookup(props.sessionId);

    if (found.outcome === 'unreadable') {
      this.log.failure({
        event: props.event,
        cause: found.cause,
        now: new Date(),
      });
    }

    return found.outcome === 'found' ? found.scope : undefined;
  }
}
