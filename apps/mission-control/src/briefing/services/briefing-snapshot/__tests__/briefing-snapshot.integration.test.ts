import { describe, expect, it } from 'vitest';

import { StoredAgentSessions } from '#src/briefing/__tests__/support/stored-agent-sessions.ts';
import {
  briefedPersonId,
  BriefingWorld,
} from '#src/briefing/__tests__/support/briefing-world.ts';
import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

describe('SourcedBriefingSnapshot agents across workspaces', () => {
  it('reads what the person’s service accounts reported in every workspace they belong to', async () => {
    const world = new BriefingWorld();
    const elsewhere = '00000000-0000-4000-8000-00000000000c';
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

    const digest = await world
      .snapshot()
      .of({ userId: briefedPersonId, now: fixedNow, previousBriefingAt: null });

    expect(digest.counts.agents).toBe(2);
  });
});
