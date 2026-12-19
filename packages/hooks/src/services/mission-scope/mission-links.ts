import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { MissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { SessionMission } from '#src/services/mission-scope/session-mission.js';

const storedMissionLinksPropsSchema = z.object({
  missions: z.custom<MissionScopeStore>(),
  log: z.custom<HookLog>(),
});

export type StoredMissionLinksProps = z.input<
  typeof storedMissionLinksPropsSchema
>;

const linkedSchema = agentQuestion.payload.pick({ links: true });

const bareNumber = /^\d+$/;

/** The epic or initiative a session's mission runs over, as `agent.question` and `agent.artifact` links. */
export interface MissionLinkValues {
  epic?: string | undefined;
  initiative?: string | undefined;
}

/** Finds the links of the mission a session is running. */
export interface MissionLinks {
  /** The epic or initiative of the session's mission, by the mission's kind. Neither when there is no usable mission record; never fails. */
  forSession(sessionId: string): Promise<MissionLinkValues>;
}

/**
 * `MissionLinks` from the session's mission record. A bare epic number becomes `owner/name#number`
 * and a bare initiative number becomes `owner/projects/number` when the record names its
 * repository, and any other ID is used as it is. A record that is missing, damaged or holds an ID
 * too long for a link adds nothing, and a damaged one is logged.
 */
export class StoredMissionLinks implements MissionLinks {
  private readonly mission: SessionMission;
  private readonly log: HookLog;

  constructor(props: StoredMissionLinksProps) {
    const valid = storedMissionLinksPropsSchema.parse(props);

    this.mission = new SessionMission({
      store: valid.missions,
      log: valid.log,
    });
    this.log = valid.log;
  }

  async forSession(sessionId: string): Promise<MissionLinkValues> {
    try {
      const scope = await this.mission.current({
        sessionId,
        event: 'mission-links',
      });

      if (scope === undefined) {
        return {};
      }

      const { kind, id, repository } = scope;
      const reference = linkedSchema.safeParse({
        links: {
          [kind]: StoredMissionLinks.qualified({ kind, id, repository }),
        },
      });

      return reference.success ? (reference.data.links ?? {}) : {};
    } catch (cause) {
      this.log.failure({ event: 'mission-links', cause, now: new Date() });
      return {};
    }
  }

  /** A bare number placed by the mission's repository: an epic is `owner/name#number`, and an initiative, a GitHub Project of the owner, is `owner/projects/number`. */
  private static qualified(props: {
    kind: 'epic' | 'initiative';
    id: string;
    repository: string | undefined;
  }): string {
    const { kind, id, repository } = props;

    if (!bareNumber.test(id) || repository === undefined) {
      return id;
    }

    return kind === 'initiative'
      ? `${repository.split('/')[0] ?? ''}/projects/${id}`
      : `${repository}#${id}`;
  }
}
