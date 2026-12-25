import {
  BriefingWorld,
  otherPersonId,
} from '#src/briefing/__tests__/support/briefing-world.ts';
import { StoredAgentSessions } from '#src/briefing/__tests__/support/stored-agent-sessions.ts';

export const studioId = '20000000-0000-4000-8000-000000000001';
export const quietBenchId = '20000000-0000-4000-8000-000000000002';
export const reviewerId = '20000000-0000-4000-8000-000000000003';
export const nobodyId = '00000000-0000-4000-8000-0000000000ff';
export const strangerBenchId = '20000000-0000-4000-8000-000000000004';
const strangerWorkspaceId = '00000000-0000-4000-8000-00000000000d';

/** Ada's world with two benches, an agent account and a stranger's bench, each reporting sessions. */
export class StockedWorld {
  static async build(): Promise<BriefingWorld> {
    const world = new BriefingWorld();
    await world.storeObjectives();
    await world.storeGithub();
    await world.addBench({ id: studioId, benchId: 'studio-mac' });
    await world.addBench({ id: quietBenchId, benchId: 'quiet-mac' });
    await world.addAgentAccount({ id: reviewerId, agentName: 'ci-reviewer' });
    await world.addBench({
      id: strangerBenchId,
      benchId: 'other-mac',
      ownerUserId: otherPersonId,
      workspaceId: strangerWorkspaceId,
    });
    StockedWorld.report(world);
    return world;
  }

  private static report(world: BriefingWorld): void {
    world.sessions
      .add(
        StoredAgentSessions.state({
          reportedBy: studioId,
          sessionId: 'session-a',
          question: {
            text: 'Which database should the sync use?',
            options: [
              { label: 'Postgres', description: 'secret-option-description' },
            ],
          },
          status: 'question',
        }),
      )
      .add(
        StoredAgentSessions.state({
          reportedBy: studioId,
          sessionId: 'session-a',
          agentId: 'sub-1',
          updatedAt: '2026-11-26T11:45:00.000Z',
        }),
      )
      .add(
        StoredAgentSessions.state({
          reportedBy: reviewerId,
          sessionId: 'session-b',
          reporterName: 'ci-reviewer',
          benchId: null,
          status: 'error',
          error: { kind: 'tool', message: 'The test run exited with 1' },
          updatedAt: '2026-11-26T10:00:00.000Z',
        }),
      )
      .add(
        StoredAgentSessions.state({
          reportedBy: strangerBenchId,
          sessionId: 'session-c',
          reporterName: 'other-mac',
          summary: 'Somebody else’s work',
        }),
      )
      .add(
        StoredAgentSessions.state({
          reportedBy: quietBenchId,
          sessionId: 'session-d',
          updatedAt: '2026-11-24T11:00:00.000Z',
        }),
      );
  }
}
