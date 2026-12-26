import { describe, expect, it } from 'vitest';

import { StoredAgentSessions } from '#src/briefing/__tests__/support/stored-agent-sessions.ts';
import { BriefingWorld } from '#src/briefing/__tests__/support/briefing-world.ts';

const elsewhere = '00000000-0000-4000-8000-00000000000c';

describe('SourcedBriefingSnapshot agents across workspaces', () => {
  it('reads what the service accounts of the asked workspace reported, and no other’s', async () => {
    const world = new BriefingWorld();
    const home = '00000000-0000-4000-8000-0000000000d1';
    const away = '00000000-0000-4000-8000-0000000000d2';
    await world.addBench({ id: home, benchId: 'home-mac' });
    await world.addBench({
      id: away,
      benchId: 'away-mac',
      workspaceId: elsewhere,
    });
    world.sessions
      .add(
        StoredAgentSessions.state({ reportedBy: home, sessionId: 'at-home' }),
      )
      .add(
        StoredAgentSessions.state({
          reportedBy: away,
          sessionId: 'abroad',
          workspaceId: elsewhere,
        }),
      );

    const digest = await world.digest();

    expect(digest.counts).toMatchObject({ agents: 1, benches: 1 });
    expect(digest.benches.map(({ benchId }) => benchId)).toEqual(['home-mac']);
  });
});
