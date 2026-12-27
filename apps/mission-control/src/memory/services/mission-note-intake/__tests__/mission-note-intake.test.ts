import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { beforeEach, describe, expect, it } from 'vitest';

import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { FailingLiveEvents } from '#src/live/__tests__/support/failing-live-events.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import {
  MissionNoteFixtures,
  noteIds,
} from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import type { MissionNoteMessage } from '#src/memory/contracts/mission-note.ts';
import { MissionNoteOwnerNotFoundError } from '#src/memory/errors.ts';
import type { MissionNoteIntakeResult } from '#src/memory/services/mission-note-intake/mission-note-intake-result.ts';
import {
  type MissionNoteIntake,
  StoredMissionNoteIntake,
} from '#src/memory/services/mission-note-intake/mission-note-intake.ts';

const caller: AgentCaller = {
  principalId: noteIds.deskBench,
  workspaceId: foundingWorkspaceId,
  keyId: 'desk-key',
  scopes: [],
  hue: 'blue',
  account: { kind: 'bench', benchId: 'desk-bench' },
};
const deskBench: ServicePrincipal = {
  id: noteIds.deskBench,
  email: `svc-${noteIds.deskBench}@service.invalid`,
  name: 'Desk bench',
  ownerUserId: noteIds.ada,
  workspaceId: foundingWorkspaceId,
  benchId: 'desk-bench',
  agentName: null,
  description: 'The desk machine',
  hue: 'neutral',
  scopes: [],
  createdAt: '2026-11-01T00:00:00.000Z',
  personal: false,
};

let notes: InMemoryMissionNotes;
let published: LiveEvent[];
let liveEvents: InProcessLiveEvents;
let intake: StoredMissionNoteIntake;
let desk: DeskBenchAgent;

beforeEach(() => {
  notes = new InMemoryMissionNotes();
  published = [];
  liveEvents = new InProcessLiveEvents();
  liveEvents.subscribe((event) => published.push(event));
  intake = new StoredMissionNoteIntake({
    notes,
    principals: { find: async () => deskBench },
    liveEvents,
  });
  desk = new DeskBenchAgent(intake);
});

class DeskBenchAgent {
  private readonly intake: MissionNoteIntake;

  constructor(intake: MissionNoteIntake) {
    this.intake = intake;
  }

  take(message: MissionNoteMessage): Promise<MissionNoteIntakeResult> {
    return this.intake.take({ caller, reporterName: 'desk-bench', message });
  }
}

describe('StoredMissionNoteIntake filing a note', () => {
  it('keeps a note of exactly 500 characters', async () => {
    const message = MissionNoteFixtures.decision({
      question: 'q'.repeat(250),
      choice: 'c'.repeat(250),
      reason: undefined,
    });

    expect(await desk.take(message)).toEqual({
      outcome: 'created',
      noteId: message.id,
    });
  });

  it("files a bare epic number under the payload's repository", async () => {
    await desk.take(
      MissionNoteFixtures.handoff({
        scope: { kind: 'epic', id: '979' },
        repository: 'Example/Widgets',
      }),
    );

    expect(
      await notes.listForScope({
        workspaceId: foundingWorkspaceId,
        repository: 'example/widgets',
        scopeKind: 'epic',
        scopeId: '979',
      }),
    ).toHaveLength(1);
  });
});

describe('StoredMissionNoteIntake naming who wrote a note', () => {
  it('files a note under the key’s workspace and person, with the agent as its author', async () => {
    const message = MissionNoteFixtures.problem({
      ticket: 'https://github.com/Example/Widgets/issues/12',
      agentId: 'agent-7',
      agentType: 'ticket-agent',
    });

    await desk.take(message);

    expect(
      await notes.find({ workspaceId: foundingWorkspaceId, id: message.id }),
    ).toMatchObject({
      ownerUserId: noteIds.ada,
      reportedBy: noteIds.deskBench,
      ticketRef: 'example/widgets#12',
      author: {
        kind: 'agent',
        reporterName: 'desk-bench',
        harness: 'claude-code',
        sessionId: 'session-notes',
        agentId: 'agent-7',
        agentType: 'ticket-agent',
      },
      fields: { whatBroke: 'The build hung.', fixed: false, area: 'tooling' },
    });
  });

  it('answers duplicate with the same noteId when the envelope comes again', async () => {
    const message = MissionNoteFixtures.observation();
    await desk.take(message);

    expect(await desk.take(message)).toEqual({
      outcome: 'duplicate',
      noteId: message.id,
    });
  });
});

describe('StoredMissionNoteIntake announcing changed notes', () => {
  it('announces the scope key to the workspace for a stored note', async () => {
    await desk.take(MissionNoteFixtures.decision());

    expect(published).toEqual([
      {
        type: 'mission.notes-changed',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: { repository: 'example/widgets', kind: 'epic', id: '979' },
      },
    ]);
  });

  it('announces nothing for a note sent again', async () => {
    const message = MissionNoteFixtures.decision();
    await desk.take(message);
    published.length = 0;

    await desk.take(message);

    expect(published).toEqual([]);
  });

  it('still stores the note and answers created when the live stream fails', async () => {
    const failing = new FailingLiveEvents();
    const brokenDesk = new DeskBenchAgent(
      new StoredMissionNoteIntake({
        notes,
        principals: { find: async () => deskBench },
        liveEvents: failing,
      }),
    );
    const message = MissionNoteFixtures.decision();

    const result = await brokenDesk.take(message);

    expect(result).toEqual({ outcome: 'created', noteId: message.id });
    expect(failing.attempts).toBe(1);
    expect(notes.size()).toBe(1);
  });

  it('announces nothing for a refused note', async () => {
    await desk.take(
      MissionNoteFixtures.decision({ question: 'q'.repeat(501) }),
    );

    expect(published).toEqual([]);
  });
});

describe('StoredMissionNoteIntake refusing a note', () => {
  it('refuses a 501-character note with note-too-long', async () => {
    const message = MissionNoteFixtures.decision({
      question: 'q'.repeat(250),
      choice: 'c'.repeat(250),
      reason: 'r',
    });

    expect(await desk.take(message)).toEqual({
      outcome: 'invalid',
      reason: 'note-too-long',
      issues: [
        {
          path: 'payload',
          message:
            "A note's text fields may add up to 500 characters; this one adds up to 501. Shorten it.",
        },
      ],
    });
    expect(notes.size()).toBe(0);
  });

  it('answers unknown-replaces naming the id it could not find', async () => {
    const replaces = '00000000-0000-4000-8000-000000000999';

    expect(
      await desk.take(MissionNoteFixtures.decision({ replaces })),
    ).toMatchObject({
      outcome: 'invalid',
      reason: 'unknown-replaces',
      issues: [
        {
          path: 'payload.replaces',
          message: expect.stringContaining(replaces),
        },
      ],
    });
  });
});

describe('StoredMissionNoteIntake limiting observations', () => {
  it('answers observation-limit with an issue the agent can act on', async () => {
    const observation = () =>
      MissionNoteFixtures.observation({ ticket: 'example/widgets#12' });
    for (let count = 0; count < 3; count += 1) {
      await desk.take(observation());
    }

    expect(await desk.take(observation())).toMatchObject({
      outcome: 'invalid',
      reason: 'observation-limit',
      issues: [{ path: 'payload.ticket' }],
    });
    expect(notes.size()).toBe(3);
  });

  it('answers observation-limit for the scope when the note has no ticket', async () => {
    for (let count = 0; count < 3; count += 1) {
      await desk.take(MissionNoteFixtures.observation());
    }

    const refused = await desk.take(MissionNoteFixtures.observation());

    expect(refused).toMatchObject({
      outcome: 'invalid',
      reason: 'observation-limit',
      issues: [
        {
          path: 'payload',
          message: expect.stringContaining('without a ticket'),
        },
      ],
    });
    expect(notes.size()).toBe(3);
  });

  it('answers observation-limit for the scope when the ticket is a bare #12 Dash cannot place', async () => {
    const observation = () =>
      MissionNoteFixtures.observation({ ticket: '#12' });
    for (let count = 0; count < 3; count += 1) {
      await desk.take(observation());
    }

    const refused = await desk.take(observation());

    expect(refused).toMatchObject({
      outcome: 'invalid',
      reason: 'observation-limit',
      issues: [
        {
          path: 'payload',
          message: expect.stringContaining('without a ticket'),
        },
      ],
    });
    expect(notes.size()).toBe(3);
  });
});

describe('StoredMissionNoteIntake for a key that belongs to no person', () => {
  it('throws when the key belongs to no person', async () => {
    const orphan = new StoredMissionNoteIntake({
      notes,
      principals: { find: async () => null },
      liveEvents,
    });

    await expect(
      orphan.take({
        caller,
        reporterName: 'desk-bench',
        message: MissionNoteFixtures.handoff(),
      }),
    ).rejects.toBeInstanceOf(MissionNoteOwnerNotFoundError);
  });
});
