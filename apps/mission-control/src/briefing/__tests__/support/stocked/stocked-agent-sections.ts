import { expect } from 'vitest';

/** The agents the stocked world's snapshot holds. */
export const stockedAgents = [
  {
    ref: 'ag1',
    agentName: 'studio-mac',
    harness: 'claude-code',
    benchId: 'studio-mac',
    status: 'question',
    summary: 'Fixing the flaky sync test',
    question: 'Which database should the sync use?',
    error: null,
    repository: 'acme/app',
    branch: 'fix-sync',
    subagents: 1,
    lastHeartbeatAt: '2026-11-26T11:45:00.000Z',
  },
  expect.objectContaining({
    ref: 'ag2',
    agentName: 'ci-reviewer',
    status: 'error',
    error: { kind: 'tool', message: 'The test run exited with 1' },
  }),
];

/** Its benches, the one with a heartbeat first. */
export const stockedBenches = [
  {
    ref: 'bn1',
    benchId: 'studio-mac',
    description: 'The studio-mac desk',
    lastHeartbeatAt: '2026-11-26T11:45:00.000Z',
  },
  {
    ref: 'bn2',
    benchId: 'quiet-mac',
    description: 'The quiet-mac desk',
    lastHeartbeatAt: null,
  },
];
