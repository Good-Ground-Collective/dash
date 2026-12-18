import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { MissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

const agentLinkFillerPropsSchema = z.object({
  missions: z.custom<MissionScopeStore>(),
  log: z.custom<HookLog>(),
});

export type AgentLinkFillerProps = z.input<typeof agentLinkFillerPropsSchema>;

const linkedSchema = agentQuestion.payload.pick({ links: true });

/** The `links` an agent gave, which a question and an artifact carry in the same shape. */
export type AgentLinks = z.output<typeof linkedSchema>['links'];

const bareNumber = /^\d+$/;

/**
 * Completes the `links` of a question or artifact with what Dash knows about where the agent works:
 * the repository and branch of its folder, and the epic or initiative of the mission its session
 * is running. A value the agent gave is never replaced. The folder's branch only goes with the
 * folder's own repository. A mission's bare epic number becomes `owner/name#number` and a bare
 * initiative number becomes `owner/projects/number` when the mission record names its repository,
 * and any other ID is used as it is. A mission record that is
 * missing, damaged or holds an ID too long for a link adds nothing and never fails the call.
 */
export class AgentLinkFiller {
  private readonly missions: MissionScopeStore;
  private readonly log: HookLog;

  constructor(props: AgentLinkFillerProps) {
    const valid = agentLinkFillerPropsSchema.parse(props);

    this.missions = valid.missions;
    this.log = valid.log;
  }

  /** `undefined` when there is nothing to link. */
  async fill(props: {
    sessionId: string;
    cwd: string | undefined;
    given: AgentLinks;
  }): Promise<AgentLinks> {
    const given = props.given ?? {};
    const workspace = WorkspaceProbe.describe(props.cwd);
    const mission = await this.missionLinks(props.sessionId);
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

  /** The epic or initiative of the session's mission, by the mission's kind. Neither when there is no usable mission record. */
  private async missionLinks(
    sessionId: string,
  ): Promise<{ epic?: string | undefined; initiative?: string | undefined }> {
    try {
      const found = await this.missions.lookup(sessionId);

      if (found.outcome === 'unreadable') {
        this.log.failure({
          event: 'mcp-links',
          cause: found.cause,
          now: new Date(),
        });
      }
      if (found.outcome !== 'found') {
        return {};
      }

      const { kind, id, repository } = found.scope;
      const reference = linkedSchema.safeParse({
        links: { [kind]: AgentLinkFiller.qualified({ kind, id, repository }) },
      });

      return reference.success ? (reference.data.links ?? {}) : {};
    } catch (cause) {
      this.log.failure({ event: 'mcp-links', cause, now: new Date() });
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
