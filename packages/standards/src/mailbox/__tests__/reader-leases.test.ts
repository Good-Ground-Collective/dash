import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ReaderLeases, SessionMailbox } from '#src/mailbox/index.js';

const now = new Date('2026-12-07T10:00:00.000Z');

describe('ReaderLeases.anyFresh', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'reader-leases-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function writeLease(name: string, contents: string): void {
    const directory = SessionMailbox.readersDirectory(root);

    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, name), contents);
  }

  function lease(expiresAt: string): string {
    return JSON.stringify({
      reader: 'hooks-relay',
      pid: 42,
      renewedAt: '2026-12-07T09:00:00.000Z',
      expiresAt,
    });
  }

  it('finds no reader when the folder is missing', () => {
    expect(ReaderLeases.anyFresh(root, now)).toBe(false);
  });

  it('finds a reader whose lease expires in the future', () => {
    writeLease('hooks-relay.json', lease('2026-12-07T10:00:00.001Z'));

    expect(ReaderLeases.anyFresh(root, now)).toBe(true);
  });

  it('ignores a lease that has expired, including one expiring exactly now', () => {
    writeLease('hooks-relay.json', lease('2026-12-07T10:00:00.000Z'));
    writeLease('bench-daemon.json', lease('2026-12-07T09:59:59.000Z'));

    expect(ReaderLeases.anyFresh(root, now)).toBe(false);
  });

  it('ignores malformed files, dot-files and other extensions', () => {
    writeLease('broken.json', '{not json');
    writeLease('wrong-shape.json', JSON.stringify({ expiresAt: 'tomorrow' }));
    writeLease('.hooks-relay.json.1.tmp', lease('2026-12-07T11:00:00.000Z'));
    writeLease('.hidden.json', lease('2026-12-07T11:00:00.000Z'));
    writeLease('notes.txt', lease('2026-12-07T11:00:00.000Z'));

    expect(ReaderLeases.anyFresh(root, now)).toBe(false);
  });

  it('counts one fresh lease among expired and malformed ones', () => {
    writeLease('a.json', lease('2026-12-07T09:00:00.000Z'));
    writeLease('b.json', 'nope');
    writeLease('c.json', lease('2026-12-07T10:10:00.000Z'));

    expect(ReaderLeases.anyFresh(root, now)).toBe(true);
  });
});
