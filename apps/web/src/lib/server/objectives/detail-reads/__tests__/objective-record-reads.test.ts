import { afterEach, describe, expect, it, vi } from 'vitest';
import { SampleNotes } from '#lib/objectives/notes/__tests__/support/sample-notes.ts';
import {
  ada,
  DetailVisit,
  noteReadAt,
  noteScope,
} from '#lib/server/objectives/__tests__/support/detail-visit.ts';
import { MissionControlObjectiveRecordReads } from '#lib/server/objectives/detail-reads/objective-record-reads.ts';

const reads = new MissionControlObjectiveRecordReads({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => vi.restoreAllMocks());

describe('MissionControlObjectiveRecordReads attention', () => {
  it('reads what is stuck in the objective', async () => {
    const records = await reads.all(
      new DetailVisit({ id: 'E_1', viewer: ada }).event,
      'E_1',
    );

    expect(records.attention).toEqual({ items: [], incomplete: [] });
  });

  it('reads a failure as unknown, and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const records = await reads.all(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        attention: () => new Response('down', { status: 503 }),
      }).event,
      'E_1',
    );

    expect(records.attention).toBeNull();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('what needs attention in E_1'),
    );
  });
});

describe('MissionControlObjectiveRecordReads profile', () => {
  const engineer = {
    name: 'Grace Hopper',
    avatarUrl: null,
    source: 'jira-epic',
    inherited: false,
  };

  it('reads the stored engineer and description for the objective', async () => {
    const visit = new DetailVisit({
      id: 'E_1',
      viewer: ada,
      profile: () => Response.json({ description: '# Why', engineer }),
    });

    const records = await reads.all(visit.event, 'E_1');

    expect(records.profile).toEqual({ description: '# Why', engineer });
    expect(visit.queries).toContain('GET /objectives/E_1/detail');
  });

  it('marks the profile unread when the detail read fails, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const records = await reads.all(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        profile: () => new Response('down', { status: 503 }),
      }).event,
      'E_1',
    );

    expect(records.profile).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('MissionControlObjectiveRecordReads notes', () => {
  const wireNotes = () =>
    Response.json({
      scope: noteScope,
      readAt: noteReadAt,
      notes: [
        JSON.parse(JSON.stringify(SampleNotes.decision({ isNew: true }))),
      ],
    });

  it('reads the notes with their scope and read time and does not mark them seen', async () => {
    const visit = new DetailVisit({ id: 'E_1', viewer: ada, notes: wireNotes });

    const records = await reads.all(visit.event, 'E_1');

    expect(records.notes).toMatchObject({
      status: 'loaded',
      scope: noteScope,
      readAt: noteReadAt,
      notes: [{ kind: 'decision', isNew: true }],
    });
    expect(visit.queries).toContain('GET /objectives/E_1/notes');
    expect(visit.queries).not.toContain('POST /objectives/E_1/notes/seen');
  });

  it('reads a failed notes read as failed, and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const visit = new DetailVisit({
      id: 'E_1',
      viewer: ada,
      notes: () => new Response('down', { status: 503 }),
    });

    const records = await reads.all(visit.event, 'E_1');

    expect(records.notes).toEqual({ status: 'failed' });
    expect(warn).toHaveBeenCalledOnce();
  });
});
