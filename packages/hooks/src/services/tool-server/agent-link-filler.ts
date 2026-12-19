import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { MissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import {
  type MissionLinks,
  StoredMissionLinks,
} from '#src/services/mission-scope/mission-links.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

const agentLinkFillerPropsSchema = z.object({
  missions: z.custom<MissionScopeStore>(),
  log: z.custom<HookLog>(),
});

export type AgentLinkFillerProps = z.input<typeof agentLinkFillerPropsSchema>;

const linkedSchema = agentQuestion.payload.pick({ links: true });

/** The `links` an agent gave, which a question and an artifact carry in the same shape. */
export type AgentLinks = z.output<typeof linkedSchema>['links'];

/**
 * Completes the `links` of a question or artifact with what Dash knows about where the agent works:
 * the repository and branch of its folder, and the epic or initiative of the mission its session
 * is running. A value the agent gave is never replaced. The folder's branch only goes with the
 * folder's own repository. The mission's links come from `StoredMissionLinks`, and a mission
 * record that adds none never fails the call.
 */
export class AgentLinkFiller {
  private readonly mission: MissionLinks;

  constructor(props: AgentLinkFillerProps) {
    const valid = agentLinkFillerPropsSchema.parse(props);

    this.mission = new StoredMissionLinks({
      missions: valid.missions,
      log: valid.log,
    });
  }

  /** `undefined` when there is nothing to link. */
  async fill(props: {
    sessionId: string;
    cwd: string | undefined;
    given: AgentLinks;
  }): Promise<AgentLinks> {
    const given = props.given ?? {};
    const workspace = WorkspaceProbe.describe(props.cwd);
    const mission = await this.mission.forSession(props.sessionId);
    const inFolderRepository =
      given.repository === undefined ||
      given.repository === workspace?.repository;
    const links = {
      ...given,
      repository: given.repository ?? workspace?.repository,
      branch:
        given.branch ?? (inFolderRepository ? workspace?.branch : undefined),
      epic: given.epic ?? mission.epic,
      initiative: given.initiative ?? mission.initiative,
    };

    return Object.values(links).some((value) => value !== undefined)
      ? links
      : undefined;
  }
}
