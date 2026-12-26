import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { MemoryHarness } from '#src/memory/__tests__/support/memory-harness.ts';
import {
  RecallTracker,
  recallUrls,
} from '#src/memory/__tests__/support/recall-tracker.ts';
import { MissionNoteFixtures } from '#src/memory/__tests__/support/mission-note-fixtures.ts';

const query = 'repository=example%2Fwidgets&kind=epic&id=979';
const reporterName = 'desk-bench';

let served: MemoryHarness;
let authorization: string;

beforeEach(async () => {
  served = await MemoryHarness.start();
  authorization = await served.keyFor(bench);
});

afterEach(async () => {
  await served.stop();
});

describe('GET /api/agents/:reporterName/missions/memory', () => {
  it('answers the recall set with an ETag', async () => {
    const draft = await served.keepNote('decision');

    const response = await served.recall({
      reporterName,
      authorization,
      query,
    });

    expect(response.statusCode).toBe(200);
    expect(response.etag).toMatch(/^"[0-9a-f]{32}"$/u);
    expect(response.body).toMatchObject({
      scope: { repository: 'example/widgets', kind: 'epic', id: '979' },
      notes: [{ kind: 'decision', noteId: draft.id }],
    });
  });

  it('answers 304 for a matching If-None-Match', async () => {
    await served.keepNote('decision');
    const first = await served.recall({ reporterName, authorization, query });

    const again = await served.recall({
      reporterName,
      authorization,
      query,
      ifNoneMatch: first.etag ?? '',
    });

    expect(again).toMatchObject({ statusCode: 304, etag: first.etag });
  });

  it('answers 200 after a note changes', async () => {
    await served.keepNote('decision');
    const first = await served.recall({ reporterName, authorization, query });
    await served.keepNote('handoff');

    const again = await served.recall({
      reporterName,
      authorization,
      query,
      ifNoneMatch: first.etag ?? '',
    });

    expect(again.statusCode).toBe(200);
    expect(again.etag).not.toBe(first.etag);
  });
});

describe('GET /api/agents/:reporterName/missions/memory refusals', () => {
  it('answers 403 without heartbeat:write', async () => {
    const quiet = await served.keyFor({
      kind: 'bench',
      name: 'Quiet Mac',
      description: 'A bench that cannot report',
      benchId: 'quiet-mac',
      scopes: ['telemetry:write'],
    });

    const response = await served.recall({
      reporterName: 'quiet-mac',
      authorization: quiet,
      query,
    });

    expect(response.statusCode).toBe(403);
  });

  it('answers 400 without kind or id', async () => {
    const answers = await Promise.all(
      ['id=979', 'kind=epic', 'kind=epic&id=%20'].map((missing) =>
        served.recall({ reporterName, authorization, query: missing }),
      ),
    );

    expect(answers.map(({ statusCode }) => statusCode)).toEqual([
      400, 400, 400,
    ]);
  });
});

describe('GET /api/agents/:reporterName/missions/memory owners', () => {
  it('answers 403 when an agent key asks under another name', async () => {
    const own = await served.keyFor(agent);

    const response = await served.recall({
      reporterName: 'someone-else',
      authorization: own,
      query,
    });

    expect(response.statusCode).toBe(403);
  });
});

describe('GET /api/agents/:reporterName/missions/memory across workspaces', () => {
  it('places the mission by the objectives of the key’s workspace', async () => {
    const elsewhere = await served.keyElsewhereFor({
      kind: 'bench',
      name: 'Other desk',
      description: 'A desk in another workspace',
      benchId: 'other-desk',
      scopes: ['heartbeat:write'],
    });
    const epic = { nodeId: 'e979', url: recallUrls.epic };
    const initiative = { nodeId: 'i5', url: recallUrls.initiative };
    const connectedBy = served.ownerId();
    await new RecallTracker({ records: served.records, connectedBy }).read({
      initiatives: [initiative],
      epics: [epic],
      placements: [{ initiativeNodeId: 'i5', epicNodeId: 'e979' }],
    });
    await new RecallTracker({
      records: served.records,
      connectedBy,
      workspaceId: elsewhere.workspaceId,
    }).read({ epics: [epic] });
    await served.notes.store(
      MissionNoteFixtures.draft('decision', {
        ownerUserId: connectedBy,
        repository: 'example',
        scopeKind: 'initiative',
        scopeId: '5',
      }),
    );

    const here = await served.recall({ reporterName, authorization, query });
    const there = await served.recall({
      reporterName: 'other-desk',
      authorization: elsewhere.authorization,
      query,
    });

    expect(here.body).toMatchObject({ notes: [{ kind: 'decision' }] });
    expect(there.body).toMatchObject({ notes: [] });
  });
});

describe('GET /api/agents/:reporterName/missions/memory between workspaces', () => {
  it('recalls each workspace’s own notes and never the other’s', async () => {
    const elsewhere = await served.keyElsewhereFor({
      kind: 'bench',
      name: 'Other desk',
      description: 'A desk in another workspace',
      benchId: 'other-desk',
      scopes: ['heartbeat:write'],
    });
    const ours = await served.keepNote('decision');
    const theirs = MissionNoteFixtures.draft('decision', {
      workspaceId: elsewhere.workspaceId,
    });
    await served.notes.store(theirs);

    const here = await served.recall({ reporterName, authorization, query });
    const there = await served.recall({
      reporterName: 'other-desk',
      authorization: elsewhere.authorization,
      query,
    });

    expect(here.body).toMatchObject({ notes: [{ noteId: ours.id }] });
    expect(here.body).not.toMatchObject({ notes: [{ noteId: theirs.id }] });
    expect(there.body).toMatchObject({ notes: [{ noteId: theirs.id }] });
  });

  it('answers 401 to a key that is not one', async () => {
    const response = await served.recall({
      reporterName,
      authorization: 'Bearer nonsense',
      query,
    });

    expect(response.statusCode).toBe(401);
  });
});
