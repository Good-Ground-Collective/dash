import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { ReportFixtures } from '#src/__tests__/support/report-fixtures/report-fixtures.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { InboxFile } from '#src/services/inbox-file/inbox-file.js';

let scratch: ToolServerScratch;

beforeEach(() => {
  scratch = new ToolServerScratch();
});

afterEach(async () => {
  await scratch.remove();
});

class Outbox {
  /** The report's id and outbox file, once the tool has written it. */
  static async written(): Promise<{ reportId: string; file: string }> {
    const files = await RealWait.untilFound(async () => {
      const found = await scratch.outboxFiles(ReportFixtures.SESSION);
      return found.length > 0 ? found : undefined;
    }, 'the report in the outbox');
    const [name = ''] = files;

    return {
      reportId: path.basename(name, '.json'),
      file: path.join(
        scratch.mailbox(ReportFixtures.SESSION).outboxDirectory,
        name,
      ),
    };
  }

  static record(reportId: string): string {
    return scratch.mailbox(ReportFixtures.SESSION).refusedNoteFile(reportId);
  }

  static fileReport() {
    return scratch
      .reportIssueTool()
      .call(ReportFixtures.args(ReportFixtures.problem()), undefined);
  }
}

describe('ReportIssueTool waiting for Dash', () => {
  beforeEach(async () => {
    await scratch.state.installBenchService();
  });

  it('answers saved once the outbox file is gone', async () => {
    const replying = Outbox.fileReport();
    const { reportId, file } = await Outbox.written();

    await rm(file);

    expect(await RealWait.within(replying, 'the tool reply')).toMatchObject({
      structuredContent: { status: 'saved', reportId },
    });
  });

  it("answers refused with Dash's reason and issues, and deletes the record", async () => {
    const replying = Outbox.fileReport();
    const { reportId, file } = await Outbox.written();

    await InboxFile.replace(
      Outbox.record(reportId),
      JSON.stringify({
        noteId: reportId,
        reason: 'report-limit',
        issues: ['A session files at most 20 reports.'],
      }),
    );
    await rm(file);

    expect(await RealWait.within(replying, 'the tool reply')).toMatchObject({
      structuredContent: {
        status: 'refused',
        reportId,
        reason: 'report-limit',
        issues: ['A session files at most 20 reports.'],
      },
    });
    expect(await InboxFile.exists(Outbox.record(reportId))).toBe(false);
  });

  it('answers refused for a record that cannot be read', async () => {
    const replying = Outbox.fileReport();
    const { reportId, file } = await Outbox.written();

    await InboxFile.replace(Outbox.record(reportId), '{"unexpected":true}');
    await rm(file);

    expect(await RealWait.within(replying, 'the tool reply')).toMatchObject({
      structuredContent: { status: 'refused', reportId, reason: 'refused' },
    });
  });

  it('answers queued when no verdict comes', async () => {
    const reply = await scratch
      .reportIssueTool({ waitLimitMs: 50 })
      .call(ReportFixtures.args(ReportFixtures.problem()), undefined);

    expect(reply).toMatchObject({
      structuredContent: {
        status: 'queued',
        reportId: ReportFixtures.reportIdOf(reply),
      },
    });
    expect(await scratch.outboxFiles(ReportFixtures.SESSION)).toHaveLength(1);
  });
});

describe('ReportIssueTool answering queued', () => {
  it('answers queued and keeps the file when nothing on the machine will deliver it', async () => {
    const reply = await Outbox.fileReport();

    expect(reply).toMatchObject({ structuredContent: { status: 'queued' } });
    expect(await scratch.outboxFiles(ReportFixtures.SESSION)).toHaveLength(1);
  });

  it('answers queued, not an error, and logs it when a step after the write fails', async () => {
    await scratch.state.installBenchService();
    const replying = Outbox.fileReport();
    const { reportId } = await Outbox.written();

    await mkdir(Outbox.record(reportId), { recursive: true });

    expect(await RealWait.within(replying, 'the tool reply')).toMatchObject({
      structuredContent: { status: 'queued', reportId },
    });
    expect(await readFile(scratch.state.config.logPath, 'utf8')).toContain(
      'EISDIR',
    );
  });
});
