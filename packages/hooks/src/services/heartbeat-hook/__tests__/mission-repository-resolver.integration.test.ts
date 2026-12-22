import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { MissionRepositoryResolver } from '#src/services/heartbeat-hook/mission-repository-resolver.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { FlightRulesMarkerReader } from '#src/services/running-mission/flight-rules-marker-reader.js';

const sessionId = RecordedPayloads.SESSION_ID;

let state: ScratchState;
let checkout: string;
let config: HooksConfig;
let resolver: MissionRepositoryResolver;

class Scenario {
  static markerFile(harness = 'claude-code'): string {
    return path.join(
      state.directory,
      'flight-rules-home',
      'missions',
      'markers',
      FlightRulesMarkerReader.fileName({ harness, sessionId }),
    );
  }

  /** Writes the marker flight-rules leaves for the session, with the given fields on top of a valid one. */
  static async writeMarker(fields: {
    trackerIdentity?: string;
    id?: string;
    scope?: string;
    harness?: string;
  }): Promise<void> {
    const file = Scenario.markerFile(fields.harness);

    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(
      file,
      JSON.stringify({
        v: 1,
        harness: 'claude-code',
        sessionId,
        scope: 'epic',
        id: '1070',
        startedAt: '2026-12-05T10:00:00Z',
        ...fields,
      }),
    );
  }

  static repository(): Promise<string | undefined> {
    return resolver.of({
      sessionId,
      harness: 'claude-code',
      action: { verb: 'start', kind: 'epic', id: '1070', directory: checkout },
    });
  }
}

beforeEach(async () => {
  state = new ScratchState();
  config = new HooksConfig({
    stateDirectory: state.directory,
    mailboxRoot: path.join(state.directory, 'mailbox'),
    flightRulesHome: path.join(state.directory, 'flight-rules-home'),
  });
  resolver = new MissionRepositoryResolver({
    config,
    dashRecords: new FileMissionScopeStore({ config }),
    log: new FileHookLog({ logPath: config.logPath }),
  });
  checkout = path.join(state.directory, 'checkout');
  await mkdir(path.join(checkout, '.git'), { recursive: true });
  await writeFile(
    path.join(checkout, '.git', 'config'),
    '[remote "origin"]\n\turl = git@github.com:Good-Ground-Collective/flight-rules.git\n',
  );
});

afterEach(async () => {
  await state.remove();
});

describe('MissionRepositoryResolver', () => {
  it('takes the tracker repository from the marker when it differs from the clone', async () => {
    await Scenario.writeMarker({
      trackerIdentity: 'github:good-ground-collective/dash',
    });

    expect(await Scenario.repository()).toBe('good-ground-collective/dash');
  });

  it('names the same repository as the clone when tracker and clone match', async () => {
    await Scenario.writeMarker({
      trackerIdentity: 'github:good-ground-collective/flight-rules',
    });

    expect(await Scenario.repository()).toBe(
      'Good-Ground-Collective/flight-rules',
    );
  });

  it.each([
    ['a marker without trackerIdentity', {}],
    ['a non-GitHub tracker identity', { trackerIdentity: 'linear:acme/ENG' }],
    ['a malformed tracker identity', { trackerIdentity: 'github:nope' }],
    ['a marker of another mission', { trackerIdentity: 'github:a/b', id: '9' }],
    [
      'a marker of another scope',
      { trackerIdentity: 'github:a/b', scope: 'initiative' },
    ],
    [
      'a marker of another harness',
      { trackerIdentity: 'github:a/b', harness: 'codex' },
    ],
  ])('falls back to the origin remote for %s', async (_name, fields) => {
    await Scenario.writeMarker(fields);

    expect(await Scenario.repository()).toBe(
      'Good-Ground-Collective/flight-rules',
    );
  });

  it('falls back to the origin remote with no marker', async () => {
    expect(await Scenario.repository()).toBe(
      'Good-Ground-Collective/flight-rules',
    );
  });

  it('falls back to the origin remote for an unreadable marker', async () => {
    await mkdir(path.dirname(Scenario.markerFile()), { recursive: true });
    await writeFile(Scenario.markerFile(), '{not json');

    expect(await Scenario.repository()).toBe(
      'Good-Ground-Collective/flight-rules',
    );
  });
});
