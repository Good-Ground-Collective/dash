import { readdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { NotificationAbsorption } from '#src/services/permission-router/pending/notification-absorption.js';
import { PendingPermissions } from '#src/services/permission-router/pending/pending-permissions.js';

let state: ScratchState;
let pending: PendingPermissions;
let absorption: NotificationAbsorption;

class Session {
  static readonly ID = 'session-1';

  static folder(): string {
    return path.join(state.directory, 'permission-asks', Session.ID);
  }

  static async register(questionId: string, agentId?: string): Promise<void> {
    await pending.register({
      sessionId: Session.ID,
      questionId,
      fingerprint: `fp-${questionId}`,
      agentId,
    });
  }
}

beforeEach(() => {
  state = new ScratchState();
  pending = new PendingPermissions({ config: state.config });
  absorption = new NotificationAbsorption({ config: state.config });
});

afterEach(async () => {
  await state.remove();
});

describe('NotificationAbsorption absorbs', () => {
  it('lets a live ask absorb one notification, and only one', async () => {
    await Session.register('q-1');

    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: undefined }),
    ).toBe(true);
    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: undefined }),
    ).toBe(false);
    expect(await readdir(Session.folder())).toContain('q-1.absorbed');
  });

  it('lets an ask absorb a notification for its own agent, not another', async () => {
    await Session.register('q-1', 'agent-a');

    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: 'agent-b' }),
    ).toBe(false);
    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: 'agent-a' }),
    ).toBe(true);
  });

  it('lets an ask for a subagent absorb a notification that names no agent', async () => {
    await Session.register('q-1', 'agent-a');

    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: undefined }),
    ).toBe(true);
  });

  it('absorbs nothing for another session, a missing folder or a record whose process has gone', async () => {
    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: undefined }),
    ).toBe(false);

    await Session.register('q-1');
    await writeFile(
      path.join(Session.folder(), 'q-1.ask'),
      JSON.stringify({ fingerprint: 'fp', pid: 2_147_483_000 }),
    );

    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: undefined }),
    ).toBe(false);
    expect(
      await absorption.absorbs({ sessionId: 'other', agentId: undefined }),
    ).toBe(false);
  });

  it('stops absorbing once the ask is released', async () => {
    await Session.register('q-1');
    await absorption.absorbs({ sessionId: Session.ID, agentId: undefined });
    await pending.release({ sessionId: Session.ID, questionId: 'q-1' });

    expect(
      await absorption.hasAbsorbed({
        sessionId: Session.ID,
        questionId: 'q-1',
      }),
    ).toBe(false);
  });
});

describe('NotificationAbsorption credit', () => {
  it('lets the notification of an ask that ended early be absorbed once', async () => {
    await Session.register('q-1');
    await absorption.leaveCredit({
      sessionId: Session.ID,
      questionId: 'q-1',
      agentId: undefined,
    });
    await pending.release({ sessionId: Session.ID, questionId: 'q-1' });

    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: undefined }),
    ).toBe(true);
    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: undefined }),
    ).toBe(false);
  });

  it('leaves none when a notification already yielded to the ask', async () => {
    await Session.register('q-1');
    await absorption.absorbs({ sessionId: Session.ID, agentId: undefined });
    await absorption.leaveCredit({
      sessionId: Session.ID,
      questionId: 'q-1',
      agentId: undefined,
    });

    expect(await readdir(Session.folder())).not.toContain('q-1.credit');
  });
});

describe('NotificationAbsorption credit clearing', () => {
  it('is cleared by a new permission request', async () => {
    await absorption.leaveCredit({
      sessionId: Session.ID,
      questionId: 'q-1',
      agentId: undefined,
    });
    await absorption.clearCredits(Session.ID);

    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: undefined }),
    ).toBe(false);
  });

  it('is cleared by age, so it cannot hide a later prompt for long', async () => {
    await absorption.leaveCredit({
      sessionId: Session.ID,
      questionId: 'q-1',
      agentId: undefined,
    });
    const old = new Date(Date.now() - 5 * 60_000);
    await utimes(path.join(Session.folder(), 'q-1.credit'), old, old);

    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: undefined }),
    ).toBe(false);
  });

  it('absorbs only a notification for its own agent, or one that names none', async () => {
    await absorption.leaveCredit({
      sessionId: Session.ID,
      questionId: 'q-1',
      agentId: 'agent-a',
    });

    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: 'agent-b' }),
    ).toBe(false);
    expect(
      await absorption.absorbs({ sessionId: Session.ID, agentId: 'agent-a' }),
    ).toBe(true);
  });
});
