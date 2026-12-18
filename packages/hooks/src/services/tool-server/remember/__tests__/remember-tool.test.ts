import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import {
  type HookedRememberInput,
  RememberFixtures,
} from '#src/__tests__/support/remember-fixtures/remember-fixtures.js';

type NoteKind = NonNullable<HookedRememberInput['kind']>;

let scratch: ToolServerScratch;

beforeEach(async () => {
  scratch = new ToolServerScratch();
  await scratch.state.installBenchService();
});

afterEach(async () => {
  await scratch.remove();
});

class Calls {
  static remember(call: HookedRememberInput) {
    return scratch
      .rememberTool({ waitLimitMs: 0 })
      .call(RememberFixtures.args(call), undefined);
  }
}

describe('RememberTool checking a note', () => {
  it.each<[NoteKind, string[]]>([
    ['decision', ['question', 'choice']],
    ['problem', ['whatBroke', 'tried', 'fixed', 'area']],
    ['observation', ['note', 'usefulWhen']],
    ['handoff', ['whereThingsStand', 'next']],
  ])('lists each missing field of the kind %s', async (kind, fields) => {
    await RememberFixtures.mission(scratch);

    const reply = await Calls.remember({ kind, ...RememberFixtures.HOOKED });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'remember',
        problems: fields.map(
          (field) => `${field}: A ${kind} note needs ${field}.`,
        ),
      }),
    );
    expect(await scratch.outboxNames(RememberFixtures.SESSION)).toEqual([]);
  });
});

describe('RememberTool refusing a note that is too long or has no scope', () => {
  it('refuses a 501-character note before writing', async () => {
    await RememberFixtures.mission(scratch);

    const reply = await Calls.remember(
      RememberFixtures.observation({ note: 'n'.repeat(501) }),
    );

    expect(reply).toMatchObject({ isError: true });
    expect(await scratch.outboxNames(RememberFixtures.SESSION)).toEqual([]);
  });

  it('refuses a note whose fields add up to over 500 characters with note-too-long', async () => {
    await RememberFixtures.mission(scratch);

    const reply = await Calls.remember(
      RememberFixtures.observation({
        note: 'n'.repeat(300),
        usefulWhen: 'u'.repeat(201),
      }),
    );

    expect(reply).toMatchObject({
      structuredContent: { status: 'refused', reason: 'note-too-long' },
    });
    expect(await scratch.outboxNames(RememberFixtures.SESSION)).toEqual([]);
  });

  it('lists the missing field alone for a call that is also over 500 characters in all', async () => {
    await RememberFixtures.mission(scratch);

    const reply = await Calls.remember({
      kind: 'observation',
      note: 'n'.repeat(300),
      reason: 'r'.repeat(250),
      ...RememberFixtures.HOOKED,
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'remember',
        problems: ['usefulWhen: A observation note needs usefulWhen.'],
      }),
    );
    expect(await scratch.outboxNames(RememberFixtures.SESSION)).toEqual([]);
  });

  it('refuses without a mission or a scope with no-mission', async () => {
    const reply = await Calls.remember(RememberFixtures.observation());

    expect(reply).toMatchObject({
      structuredContent: { status: 'refused', reason: 'no-mission' },
    });
    expect(await scratch.outboxNames(RememberFixtures.SESSION)).toEqual([]);
  });
});

describe('RememberTool filing a note', () => {
  it('uses the given scope when there is no mission', async () => {
    await Calls.remember(
      RememberFixtures.observation({
        scope: { kind: 'initiative', id: '4' },
      }),
    );

    expect(
      await scratch.outboxEnvelopes(RememberFixtures.SESSION),
    ).toMatchObject([
      {
        kind: 'mission.observation',
        payload: {
          scope: { kind: 'initiative', id: '4' },
          sessionId: RememberFixtures.SESSION,
          harness: 'claude-code',
        },
      },
    ]);
  });
});

describe('RememberTool filling in what the call leaves out', () => {
  it('fills the scope and repository from the mission', async () => {
    await RememberFixtures.mission(scratch);

    const reply = await Calls.remember(
      RememberFixtures.observation({ agentType: 'general-purpose' }),
    );

    expect(
      await scratch.outboxEnvelopes(RememberFixtures.SESSION),
    ).toMatchObject([
      {
        id: RememberFixtures.noteIdOf(reply),
        kind: 'mission.observation',
        payload: {
          scope: { kind: 'epic', id: '979' },
          repository: 'acme/tracker',
          agentId: 'agent-1',
          agentType: 'general-purpose',
        },
      },
    ]);
    expect(reply).toMatchObject({ structuredContent: { status: 'queued' } });
  });

  it('fills the repository from the folder when there is no mission', async () => {
    const cwd = await scratch.repository({
      name: 'checkout',
      branch: 'main',
      remote: 'https://github.com/owner/name.git',
    });

    await Calls.remember(
      RememberFixtures.observation({ scope: { kind: 'epic', id: '12' }, cwd }),
    );

    expect(
      await scratch.outboxEnvelopes(RememberFixtures.SESSION),
    ).toMatchObject([
      {
        payload: {
          scope: { kind: 'epic', id: '12' },
          repository: 'owner/name',
        },
      },
    ]);
  });
});
