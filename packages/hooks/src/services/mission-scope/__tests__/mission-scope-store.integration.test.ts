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

describe('FileHeartbeatHook with a mission start that arrives after the session ended', () => {
  it('writes no record for the ended session', async () => {
    await state.run(
      'session-end',
      RecordedPayloads.for('session-end', {
        cwd: checkout,
        transcriptPath: 'unused',
      }),
    );

    await MissionSession.run('flight-rules mission start epic 662');

    expect(await MissionSession.records()).toEqual([]);
    await expect(
      stat(
        path.join(
          state.config.missionsDirectory,
          `${RecordedPayloads.SESSION_ID}.json`,
        ),
      ),
    ).rejects.toThrow();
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

describe('FileHeartbeatHook with a mission command followed by shell plumbing', () => {
  it.each([
    'flight-rules mission start epic 4747 2>&1 | tail -3',
    'flight-rules mission start epic 4747; flight-rules mission status epic 4747 | head',
  ])('records the start in %s', async (command) => {
    await MissionSession.run(command);

    expect(await MissionSession.records()).toMatchObject([
      { kind: 'epic', id: '4747' },
    ]);
  });

  it('removes the record for a stop followed by another command', async () => {
    await MissionSession.run('flight-rules mission start epic 662');
    await MissionSession.run('flight-rules mission stop; ls -la');

    expect(await MissionSession.records()).toEqual([]);
  });

  it('keeps the cd directory when the start is piped', async () => {
    await MissionSession.run(
      `cd ${checkout} && flight-rules mission start epic 662 2>&1 | tail -3`,
      { cwd: state.directory },
    );

    expect(await MissionSession.records()).toMatchObject([{ cwd: checkout }]);
  });

  it.each([
    'echo x | flight-rules mission start epic 662',
    'true && flight-rules mission start epic 662',
    'echo $(flight-rules mission start epic 662)',
    '(flight-rules mission start epic 662)',
    'flight-rules mission start epic 1 || true',
    'flight-rules mission start epic 1 && echo ok || echo failed',
  ])('writes no record for %s', async (command) => {
    await MissionSession.run(command);

    expect(await MissionSession.records()).toEqual([]);
  });

  it('leaves an existing record when a stop is followed by another start', async () => {
    await MissionSession.run('flight-rules mission start epic 662');
    await MissionSession.run(
      'flight-rules mission stop; flight-rules mission start epic 2',
    );

    expect(await MissionSession.records()).toMatchObject([{ id: '662' }]);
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

describe('FileHeartbeatHook with commands that did not take effect', () => {
  it.each([
    ['a command run after another', 'true && flight-rules mission stop', {}],
    [
      'a non-zero exit code',
      'flight-rules mission stop',
      { tool_response: { exit_code: 1 } },
    ],
    [
      'a camelCase exit code',
      'flight-rules mission stop',
      { tool_response: { exitCode: 2 } },
    ],
    [
      'an error flag',
      'flight-rules mission stop',
      { tool_response: { is_error: true } },
    ],
    [
      'a camelCase error flag',
      'flight-rules mission stop',
      { tool_response: { isError: true } },
    ],
  ])('leaves a running mission alone for %s', async (_name, command, extra) => {
    await MissionSession.run('flight-rules mission start epic 662');
    await MissionSession.run(command, extra);

    expect(await MissionSession.records()).toHaveLength(1);
  });

  it.each([
    ['a non-zero exit code', { exit_code: 1 }],
    ['an error flag', { is_error: true }],
  ])('records no start that comes back with %s', async (_name, response) => {
    await MissionSession.run('flight-rules mission start epic 662', {
      tool_response: response,
    });

    expect(await MissionSession.records()).toEqual([]);
  });

  it('still records a start whose response carries a zero exit code and malformed fields', async () => {
    await MissionSession.run('flight-rules mission start epic 662', {
      tool_response: JSON.parse(
        '{"exit_code":0,"is_error":"maybe","exitCode":"x"}',
      ),
    });

    expect(await MissionSession.records()).toHaveLength(1);
  });
});
