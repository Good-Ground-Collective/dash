import type { AgentStop } from '@good-ground-collective/agentic-communication-standards';

/** An `agent.stop` envelope as Mission Control hands it over. */
export class StopEnvelope {
  static readonly ID = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8d01';

  static for(sessionId: string) {
    return {
      schemaVersion: '1.0',
      kind: 'agent.stop',
      id: StopEnvelope.ID,
      emittedAt: '2026-12-05T10:00:00.000Z',
      payload: { sessionId, reason: 'Wrong branch' },
    } satisfies AgentStop;
  }
}
