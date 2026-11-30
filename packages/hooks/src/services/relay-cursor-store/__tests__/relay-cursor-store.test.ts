import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { OutboxReader } from '#src/services/outbox-reader/outbox-reader.js';
import { RelayCursorStore } from '#src/services/relay-cursor-store/relay-cursor-store.js';
import { relayCursorSchema } from '#src/services/relay-cursor-store/relay-cursor.js';

const fixtures = path.join(import.meta.dirname, 'fixtures');

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'dash-relay-cursor-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('RelayCursorStore with cursor files the bench daemon writes', () => {
  it('reads a cursor with an acknowledged seq', async () => {
    copyFileSync(
      path.join(fixtures, 'cursor-acked.json'),
      path.join(directory, 's1.json'),
    );

    expect(await RelayCursorStore.load(directory, 's1')).toEqual({
      inode: 4242,
      offset: 311,
      ackedSeq: 7,
    });
  });

  it('reads a cursor with no acknowledged seq yet', async () => {
    copyFileSync(
      path.join(fixtures, 'cursor-no-ack.json'),
      path.join(directory, 's1.json'),
    );

    expect(await RelayCursorStore.load(directory, 's1')).toEqual({
      inode: 4242,
      offset: 120,
      ackedSeq: null,
    });
  });

  it('reads a resumed session from the start of its new outbox file, skipping seqs already acknowledged', async () => {
    copyFileSync(
      path.join(fixtures, 'cursor-acked.json'),
      path.join(directory, 's1.json'),
    );
    const outboxPath = path.join(directory, 's1.jsonl');
    await writeFile(
      outboxPath,
      Array.from(
        { length: 10 },
        (_, seq) => `${JSON.stringify({ payload: { seq } })}\n`,
      ).join(''),
    );

    const batch = await OutboxReader.read(
      outboxPath,
      await RelayCursorStore.load(directory, 's1'),
    );

    expect(batch?.startOffset).toBe(0);
    expect(batch?.entries.map(({ seq }) => seq)).toEqual([8, 9]);
  });
});

describe('RelayCursorStore cursor files for the bench daemon to read', () => {
  it('writes cursors with the same fields the bench daemon reads', async () => {
    await RelayCursorStore.save(directory, 'acked', {
      inode: 4242,
      offset: 311,
      ackedSeq: 7,
    });
    await RelayCursorStore.save(directory, 'no-ack', {
      inode: 4242,
      offset: 120,
      ackedSeq: null,
    });

    const read = (folder: string, file: string) =>
      relayCursorSchema.parse(
        JSON.parse(readFileSync(path.join(folder, file), 'utf8')),
      );
    expect(read(directory, 'acked.json')).toEqual(
      read(fixtures, 'cursor-acked.json'),
    );
    expect(read(directory, 'no-ack.json')).toEqual(
      read(fixtures, 'cursor-no-ack.json'),
    );
  });
});
