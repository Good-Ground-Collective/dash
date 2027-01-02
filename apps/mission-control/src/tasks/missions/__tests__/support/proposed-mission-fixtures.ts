import type { HeldEpic } from '#src/objectives/contracts/held-objective.ts';
import type { TicketRecord } from '#src/objectives/contracts/objective-records.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const missionFixtureIds = {
  ada: '00000000-0000-4000-8000-00000000000a',
  agent: '00000000-0000-4000-8000-0000000000a1',
  desk: '00000000-0000-4000-8000-0000000000b1',
  laptop: '00000000-0000-4000-8000-0000000000b2',
};

/**
 * A mission Ada proposes over an epic of `acme/app`, run by an agent whose default bench is the
 * desk.
 */
export class ProposedMissionFixtures {
  static ticket(changes: Partial<TicketRecord> = {}): TicketRecord {
    return {
      nodeId: 'T1',
      title: 'Ticket 1',
      url: 'https://github.com/acme/app/issues/1',
      state: 'open',
      statusName: 'Open',
      stage: 'todo',
      priority: null,
      lastActivityAt: '2026-12-01T00:00:00Z',
      epicNodeId: 'E1',
      position: 0,
      assignees: [],
      dueDate: null,
      priorityRaw: null,
      priorityFieldId: null,
      sandbox: null,
      scopeKey: null,
      statusLabels: null,
      projectStatus: null,
      statusCategory: null,
      ...changes,
    };
  }

  static epic(changes: Partial<HeldEpic> = {}): HeldEpic {
    return {
      nodeId: 'E1',
      title: 'Epic 100',
      url: 'https://github.com/acme/app/issues/100',
      state: 'open',
      sandbox: null,
      ...changes,
    };
  }

  static objective(changes: Partial<MissionObjective> = {}): MissionObjective {
    const tickets = changes.tickets ?? [ProposedMissionFixtures.ticket()];
    return {
      id: 'E1',
      connectionId: 'connection',
      provider: 'github',
      site: null,
      level: 'epic',
      title: 'Epic 100',
      url: 'https://github.com/acme/app/issues/100',
      sandbox: null,
      epics: [],
      tickets,
      connectionTickets: tickets,
      ...changes,
    };
  }

  static mission(changes: Partial<ProposedMission> = {}): ProposedMission {
    return {
      ownerUserId: missionFixtureIds.ada,
      workspaceId: foundingWorkspaceId,
      objective: ProposedMissionFixtures.objective(),
      agent: {
        id: missionFixtureIds.agent,
        name: 'Builder',
        archived: false,
        benches: [{ benchId: missionFixtureIds.desk, isDefault: true }],
      },
      pickedRepository: undefined,
      benchId: undefined,
      claudeTokenId: undefined,
      ticketsInFlight: 1,
      ...changes,
    };
  }
}
