import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  type RecordedPayload,
  RecordedPayloads,
} from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';

const startedAt = new Date('2026-12-05T10:00:00Z');

let state: ScratchState;
let checkout: string;

class MissionSession {
  static bash(
    command: string,
    extra: Partial<RecordedPayload> = {},
  ): RecordedPayload {
    return {
      ...RecordedPayloads.for('post-tool-use', {
        cwd: checkout,
        transcriptPath: 'unused',
      }),
      tool_input: { command },
      ...extra,
    };
  }

  static async run(
    command: string,
    extra: Partial<RecordedPayload> = {},
  ): Promise<void> {
    await state.run('post-tool-use', MissionSession.bash(command, extra));
  }

  static records() {
    return new FileMissionScopeStore({ config: state.config }).list();
  }
}

beforeEach(async () => {
  state = new ScratchState();
  checkout = path.join(state.directory, 'checkout');
  await mkdir(path.join(checkout, '.git'), { recursive: true });
  await writeFile(
    path.join(checkout, '.git', 'config'),
    '[remote "origin"]\n\turl = git@github.com:Good-Ground-Collective/dash.git\n',
  );
});

afterEach(async () => {
  await state.remove();
});

describe('FileHeartbeatHook recording a session’s mission', () => {
  it('records the mission a session starts and forgets it on stop', async () => {
    await state.run(
      'post-tool-use',
      MissionSession.bash(
        `cd ${checkout} && flight-rules mission start epic 662`,
        {
          cwd: state.directory,
        },
      ),
      startedAt,
      'codex',
    );

    const file = path.join(
      state.config.missionsDirectory,
      `${RecordedPayloads.SESSION_ID}.json`,
    );
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      sessionId: RecordedPayloads.SESSION_ID,
      harness: 'codex',
      kind: 'epic',
      id: '662',
      cwd: checkout,
      repository: 'Good-Ground-Collective/dash',
      startedAt: startedAt.toISOString(),
    });
    expect((await stat(file)).mode & 0o777).toBe(0o600);

    await MissionSession.run('flight-rules mission stop');

    expect(await MissionSession.records()).toEqual([]);
  });

  it('replaces the record when a second mission starts and drops it when the session ends', async () => {
    await MissionSession.run('flight-rules mission start epic 662');
    await MissionSession.run(
      'npx @good-ground-collective/flight-rules mission start initiative 4',
    );

    expect(await MissionSession.records()).toMatchObject([
      {
        kind: 'initiative',
        id: '4',
        cwd: checkout,
        repository: 'Good-Ground-Collective/dash',
      },
    ]);

    await state.run(
      'session-end',
      RecordedPayloads.for('session-end', {
        cwd: checkout,
        transcriptPath: 'unused',
      }),
    );

    expect(await MissionSession.records()).toEqual([]);
  });
});

describe('FileHeartbeatHook recording where a mission starts', () => {
  it('records the payload directory when the command does not change it', async () => {
    await MissionSession.run('flight-rules mission start epic 662');

    expect(await MissionSession.records()).toMatchObject([
      { cwd: checkout, repository: 'Good-Ground-Collective/dash' },
    ]);
  });

  it('omits the repository when the directory is not a checkout', async () => {
    await MissionSession.run('flight-rules mission start epic 662', {
      cwd: state.directory,
    });

    const [record] = await MissionSession.records();
    expect(record).toMatchObject({ id: '662', cwd: state.directory });
    expect(record).not.toHaveProperty('repository');
  });
});

describe('FileHeartbeatHook with commands that are not the session’s mission', () => {
  it.each([
    ['a status check', 'flight-rules mission status epic 662', {}],
    ['an unrelated command', 'npm test', {}],
    [
      'a subagent',
      'flight-rules mission start epic 662',
      { agent_id: 'agent-1', agent_type: 'general-purpose' },
    ],
    [
      'a tool other than Bash',
      'flight-rules mission start epic 662',
      { tool_name: 'Write' },
    ],
  ])('writes nothing for %s', async (_name, command, extra) => {
    await MissionSession.run(command, extra);

    expect(await MissionSession.records()).toEqual([]);
  });

  it('keeps a subagent from ending the session’s mission', async () => {
    await MissionSession.run('flight-rules mission start epic 662');
    await MissionSession.run('flight-rules mission stop', {
      agent_id: 'agent-1',
    });

    expect(await MissionSession.records()).toHaveLength(1);
  });

  it('logs a record it cannot write and still writes the heartbeat', async () => {
    await writeFile(state.config.missionsDirectory, 'in the way');

    const beat = await state.run(
      'post-tool-use',
      MissionSession.bash('flight-rules mission start epic 662'),
    );

    expect(beat?.payload.status).toBe('working');
    expect(await state.log()).toContain('post-tool-use');
  });
});
