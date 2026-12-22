import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MissionNotes } from '#src/__tests__/support/mission-notes/mission-notes.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { FileSessionMissionNotes } from '#src/services/mission-memory/session-mission-notes.js';
import { FlightRulesMarkerReader } from '#src/services/running-mission/flight-rules-marker-reader.js';

const sessionId = RecordedPayloads.SESSION_ID;

let state: ScratchState;
let config: HooksConfig;
let checkout: string;

beforeEach(async () => {
  state = new ScratchState();
  config = new HooksConfig({
    stateDirectory: state.directory,
    mailboxRoot: path.join(state.directory, 'mailbox'),
    flightRulesHome: path.join(state.directory, 'flight-rules-home'),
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

describe('FileSessionMissionNotes resuming a mission tracked in another repository', () => {
  it('reads the copy of the tracker repository when no Dash record is left', async () => {
    const markers = path.join(
      state.directory,
      'flight-rules-home/missions/markers',
    );

    await mkdir(markers, { recursive: true });
    await writeFile(
      path.join(
        markers,
        FlightRulesMarkerReader.fileName({ harness: 'claude-code', sessionId }),
      ),
      JSON.stringify({
        v: 1,
        harness: 'claude-code',
        sessionId,
        scope: 'epic',
        id: '1070',
        startedAt: '2026-12-05T10:00:00Z',
        trackerIdentity: 'github:good-ground-collective/dash',
      }),
    );
    await MissionNotes.install({
      directory: config.missionMemoryDirectory,
      notes: [MissionNotes.handoff()],
      scope: {
        repository: 'good-ground-collective/dash',
        kind: 'epic',
        id: '1070',
      },
    });

    const lookup = await new FileSessionMissionNotes({
      config,
      log: new FileHookLog({ logPath: config.logPath }),
    }).find({ sessionId, cwd: checkout });

    expect(lookup).toMatchObject({
      status: 'found',
      copy: {
        scope: {
          repository: 'good-ground-collective/dash',
          kind: 'epic',
          id: '1070',
        },
      },
    });
  });
});
