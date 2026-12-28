import { randomUUID } from 'node:crypto';

import type {
  MissionDecision,
  MissionHandoff,
  MissionObservation,
  MissionProblem,
} from '@good-ground-collective/agentic-communication-standards';

import type { MissionNoteDraft } from '#src/memory/contracts/mission-note.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The people and service accounts in the note tests: Ada owns the desk bench, and Grace owns hers. */
export const noteIds = {
  ada: '00000000-0000-4000-8000-0000000000e0',
  grace: '00000000-0000-4000-8000-0000000000e1',
  deskBench: '00000000-0000-4000-8000-0000000000f1',
  graceBench: '00000000-0000-4000-8000-0000000000f2',
  /** A bench of `otherWorkspace`. */
  elsewhereBench: '00000000-0000-4000-8000-0000000000f3',
  /** A workspace other than the founding one. */
  otherWorkspace: '00000000-0000-4000-8000-0000000000d1',
} as const;

const writer = {
  sessionId: 'session-notes',
  harness: 'claude-code',
  scope: { kind: 'epic', id: '979' },
  repository: 'example/widgets',
} as const;

/** Builds the note envelopes and stored drafts the note tests share. */
export class MissionNoteFixtures {
  /**
   * A draft of `kind` Ada wrote in the founding workspace, filed under `example/widgets` epic 979,
   * with `changes` laid over. A draft of another workspace is reported by that workspace’s bench.
   */
  static draft(
    kind: MissionNoteDraft['kind'],
    changes: Partial<MissionNoteDraft> = {},
  ): MissionNoteDraft {
    return {
      id: randomUUID(),
      workspaceId: foundingWorkspaceId,
      ownerUserId: noteIds.ada,
      reportedBy:
        changes.workspaceId === noteIds.otherWorkspace
          ? noteIds.elsewhereBench
          : noteIds.deskBench,
      repository: 'example/widgets',
      scopeKind: 'epic',
      scopeId: '979',
      ticketRef: null,
      kind,
      fields: MissionNoteFixtures.fieldsOf(kind),
      author: {
        kind: 'agent',
        reporterName: 'desk-bench',
        harness: 'claude-code',
        sessionId: 'session-notes',
        agentId: null,
        agentType: null,
      },
      replaces: null,
      writtenAt: new Date('2026-12-05T10:00:00Z'),
      ...changes,
    };
  }

  static decision(
    changes: Partial<MissionDecision['payload']> = {},
  ): MissionDecision {
    return {
      schemaVersion: '1.0',
      kind: 'mission.decision',
      id: randomUUID(),
      emittedAt: '2026-12-05T10:00:00Z',
      payload: {
        ...writer,
        question: 'Which store does the cache use?',
        choice: 'In memory',
        reason: 'It is fast.',
        ...changes,
      },
    };
  }

  static problem(
    changes: Partial<MissionProblem['payload']> = {},
  ): MissionProblem {
    return {
      schemaVersion: '1.0',
      kind: 'mission.problem',
      id: randomUUID(),
      emittedAt: '2026-12-05T10:00:00Z',
      payload: {
        ...writer,
        whatBroke: 'The build hung.',
        tried: 'A clean install.',
        fixed: false,
        area: 'tooling',
        ...changes,
      },
    };
  }

  static observation(
    changes: Partial<MissionObservation['payload']> = {},
  ): MissionObservation {
    return {
      schemaVersion: '1.0',
      kind: 'mission.observation',
      id: randomUUID(),
      emittedAt: '2026-12-05T10:00:00Z',
      payload: {
        ...writer,
        note: 'Tests run slowly on the first try.',
        usefulWhen: 'Planning a test run.',
        ...changes,
      },
    };
  }

  static handoff(
    changes: Partial<MissionHandoff['payload']> = {},
  ): MissionHandoff {
    return {
      schemaVersion: '1.0',
      kind: 'mission.handoff',
      id: randomUUID(),
      emittedAt: '2026-12-05T10:00:00Z',
      payload: {
        ...writer,
        whereThingsStand: 'The store is built.',
        next: 'Wire the intake.',
        ...changes,
      },
    };
  }

  private static fieldsOf(kind: MissionNoteDraft['kind']) {
    if (kind === 'decision') {
      return { question: 'Which store?', choice: 'In memory' };
    }
    if (kind === 'problem') {
      return {
        whatBroke: 'The build hung.',
        tried: 'A clean install.',
        fixed: false,
        area: 'tooling',
      };
    }
    if (kind === 'observation') {
      return { note: 'Slow first run.', usefulWhen: 'Planning.' };
    }
    return { whereThingsStand: 'Store built.', next: 'Wire it.' };
  }
}
