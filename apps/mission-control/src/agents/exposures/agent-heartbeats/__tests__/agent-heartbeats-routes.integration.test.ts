import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AgentHeartbeatFixtures,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentsHarness } from '#src/agents/__tests__/support/agents-harness.ts';

let served: AgentsHarness;

beforeEach(async () => {
  served = await AgentsHarness.start();
  await served.useBenchKey(bench);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await served.stop();
});

const message = AgentHeartbeatFixtures.message;

const asking = {
  status: 'question',
  question: { text: 'Which?' },
} as const;

const failure = new Error('triage write failed');

describe('POST /api/agents/:reporterName/heartbeats triage failure', () => {
  it('rolls the heartbeat and session change back and publishes nothing when triage fails', async () => {
    await served.heartbeat({ seq: 1, status: 'working' });
    served.published.length = 0;
    vi.spyOn(served.needsYouItems, 'open').mockRejectedValueOnce(failure);

    const response = await served.send(
      JSON.stringify(message({ seq: 2, ...asking })),
    );
    const sessions = await served.sessions({
      headers: { cookie: served.cookie },
    });

    expect(response.statusCode).toBe(500);
    expect(served.records.heartbeats.map(({ seq }) => seq)).toEqual([1]);
    expect(sessions.body).toMatchObject({
      sessions: [{ parent: { status: 'working', highestSeq: 1 } }],
    });
    expect(served.published).toEqual([]);
    expect(await served.openNeedsYou()).toEqual([]);
  });

  it('stores the heartbeat and opens its item when the sender retries after a triage failure', async () => {
    vi.spyOn(served.needsYouItems, 'open').mockRejectedValueOnce(failure);
    const body = JSON.stringify(message({ seq: 1, ...asking }));

    const failed = await served.send(body);
    const retried = await served.send(body);

    expect(failed.statusCode).toBe(500);
    expect(retried.statusCode).toBe(201);
    expect(served.records.heartbeats).toHaveLength(1);
    expect(await served.openNeedsYou()).toMatchObject([
      { kind: 'needs_input', agentId: null },
    ]);
    expect(served.publishedNeedsYouTypes()).toEqual(['needs-you.opened']);
  });
});

describe('POST /api/agents/:reporterName/heartbeats triage order', () => {
  it('leaves no open item when seq 5 asks after seq 6 was running, and the late heartbeat changes nothing', async () => {
    await served.heartbeat({ seq: 6, status: 'working' });
    served.published.length = 0;

    await served.heartbeat({ seq: 5, ...asking });
    const sessions = await served.sessions({
      headers: { cookie: served.cookie },
    });

    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.published).toEqual([]);
    expect(sessions.body).toMatchObject({
      sessions: [{ parent: { status: 'working', highestSeq: 6 } }],
    });
  });

  it('opens no subagent item when its question arrives after the parent completed', async () => {
    await served.heartbeat({ seq: 1, status: 'complete' });
    served.published.length = 0;

    await served.heartbeat({ seq: 2, agentId: 'plan-1', ...asking });

    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.publishedNeedsYouTypes()).toEqual([]);
  });

  it('resolves a subagent question committed before the parent completed', async () => {
    await served.heartbeat({ seq: 1, status: 'working' });
    await served.heartbeat({ seq: 2, agentId: 'plan-1', ...asking });
    expect(await served.openNeedsYou()).toHaveLength(1);

    await served.heartbeat({ seq: 3, status: 'complete' });

    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.publishedNeedsYouTypes()).toEqual([
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  });
});
