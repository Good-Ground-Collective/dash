import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { RememberFixtures } from '#src/__tests__/support/remember-fixtures/remember-fixtures.js';
import { InboxFile } from '#src/services/inbox-file/inbox-file.js';

let scratch: ToolServerScratch;

beforeEach(async () => {
  scratch = new ToolServerScratch();
  await RememberFixtures.mission(scratch);
});

afterEach(async () => {
  await scratch.remove();
});

class Outbox {
  /** The note's id and outbox file, once the tool has written it. */
  static async written(): Promise<{ noteId: string; file: string }> {
    const files = await RealWait.untilFound(async () => {
      const found = await scratch.outboxFiles(RememberFixtures.SESSION);
      return found.length > 0 ? found : undefined;
    }, 'the note in the outbox');
    const [name = ''] = files;

    return {
      noteId: path.basename(name, '.json'),
      file: path.join(
        scratch.mailbox(RememberFixtures.SESSION).outboxDirectory,
        name,
      ),
    };
  }
}

describe('RememberTool waiting for Dash', () => {
  beforeEach(async () => {
    await scratch.state.installBenchService();
  });

  it('answers saved once the outbox file is gone', async () => {
    const replying = scratch
      .rememberTool()
      .call(RememberFixtures.args(RememberFixtures.observation()), undefined);
    const { noteId, file } = await Outbox.written();

    await rm(file);

    expect(await RealWait.within(replying, 'the tool reply')).toMatchObject({
      structuredContent: { status: 'saved', noteId },
    });
  });

  it("answers refused with Dash's reason from the refusal record", async () => {
    const replying = scratch
      .rememberTool()
      .call(RememberFixtures.args(RememberFixtures.observation()), undefined);
    const { noteId, file } = await Outbox.written();
    const record = scratch
      .mailbox(RememberFixtures.SESSION)
      .refusedNoteFile(noteId);

    await InboxFile.replace(
      record,
      JSON.stringify({
        noteId,
        reason: 'observation-limit',
        issues: ['The mission holds at most 20 observations.'],
      }),
    );
    await rm(file);

    expect(await RealWait.within(replying, 'the tool reply')).toMatchObject({
      structuredContent: {
        status: 'refused',
        noteId,
        reason: 'observation-limit',
        issues: ['The mission holds at most 20 observations.'],
      },
    });
    expect(await InboxFile.exists(record)).toBe(false);
  });

  it('answers queued when no verdict comes', async () => {
    const reply = await scratch
      .rememberTool({ waitLimitMs: 50 })
      .call(RememberFixtures.args(RememberFixtures.observation()), undefined);

    expect(reply).toMatchObject({ structuredContent: { status: 'queued' } });
    expect(await scratch.outboxFiles(RememberFixtures.SESSION)).toHaveLength(1);
  });
});

describe('RememberTool reading a refusal record', () => {
  beforeEach(async () => {
    await scratch.state.installBenchService();
  });

  it('answers refused for a record that does not follow the contract', async () => {
    const replying = scratch
      .rememberTool()
      .call(RememberFixtures.args(RememberFixtures.observation()), undefined);
    const { noteId, file } = await Outbox.written();

    await InboxFile.replace(
      scratch.mailbox(RememberFixtures.SESSION).refusedNoteFile(noteId),
      '{"unexpected":true}',
    );
    await rm(file);

    expect(await RealWait.within(replying, 'the tool reply')).toMatchObject({
      structuredContent: { status: 'refused', noteId, reason: 'refused' },
    });
  });
});

describe('RememberTool answering queued', () => {
  it('answers queued and keeps the file when nothing on the machine will deliver the note', async () => {
    const reply = await scratch
      .rememberTool()
      .call(RememberFixtures.args(RememberFixtures.observation()), undefined);

    expect(reply).toMatchObject({ structuredContent: { status: 'queued' } });
    expect(await scratch.outboxFiles(RememberFixtures.SESSION)).toHaveLength(1);
  });

  it('answers queued, not an error, and logs it when a step after the write fails', async () => {
    await scratch.state.installBenchService();
    const replying = scratch
      .rememberTool()
      .call(RememberFixtures.args(RememberFixtures.observation()), undefined);
    const { noteId } = await Outbox.written();

    await mkdir(
      scratch.mailbox(RememberFixtures.SESSION).refusedNoteFile(noteId),
      { recursive: true },
    );

    expect(await RealWait.within(replying, 'the tool reply')).toMatchObject({
      structuredContent: { status: 'queued', noteId },
    });
    expect(await scratch.outboxFiles(RememberFixtures.SESSION)).toHaveLength(1);
    expect(await readFile(scratch.state.config.logPath, 'utf8')).toContain(
      'EISDIR',
    );
  });
});
